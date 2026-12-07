import type {ChoiceTargetInput$} from "src/platform/types/choice-parameters";
import {choicePolicyFromDraft$, sys_choice_parameter, sys_choice_parameter_link, sys_choice_path, sys_choice_target} from "src/platform/configurator/choice-metadata";
import styles from "src/platform/configurator/choice-editors.module.css";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {attr_field, attr_memory, attr_scalar, attr_table, attr_type, md_form, md_object, md_persistent, md_scalars, type Md_root, registerType, sys_bool, sys_string} from "src/platform/metadata/metadata";
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers";
import type {MdModelClassSpec, SpecFields} from "src/platform/types/types";
import type {FForm} from "src/platform/ui/contracts/types-ui";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_usual, sys_ui_f_table_view, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import {metadataTypeRoot$} from "src/platform/metadata/impl-attr";
import {expandUnionMemberTypes$} from "src/platform/metadata/reference-family";
import {metadataPathFromParts$} from "src/platform/metadata/metadata-path";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {choiceUnionType$, choiceParameterKey$, choiceSourceType$, choiceTypeAssignable$, validateChoicePolicy$, validateChoiceValue$} from "src/platform/runtime/choice-parameters";
import {ui_enum_row_actions_show_type, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode} from "src/platform/ui/model/ui-enums";

type ChoiceEditorParameters$ = Sys_ui_form_parameters & {
    readonly field$: attr_field
    readonly owner_type$: Md_root
}

/** These editor classes are imported only by the configurator entry point. */
export class dba_choice_policy_draft extends md_object {
    declare source_type$: Md_root
    declare choice_parameters$: attr_table_wrapper<sys_choice_parameter>
    declare choice_parameter_links$: attr_table_wrapper<sys_choice_parameter_link>
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1427, description$: "Choice policy draft"}),
        instanceFields$: () => ({
            source_type$: {role: attr_type, type: md_object},
            choice_parameters$: {role: attr_table, type: sys_choice_parameter},
            choice_parameter_links$: {role: attr_table, type: sys_choice_parameter_link},
        } satisfies SpecFields<typeof dba_choice_policy_draft>),
    } satisfies MdModelClassSpec<typeof dba_choice_policy_draft>)
}

export class dba_choice_editor extends md_form {
    declare parameters$: ChoiceEditorParameters$
    declare draft$: dba_choice_policy_draft
    declare selected_fixed$: sys_choice_parameter
    declare selected_link$: sys_choice_parameter_link
    declare editor_active$: boolean
    declare error$: string
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1424, description$: "Choice policy editor"}),
        instanceFields$: () => ({
            draft$: {role: attr_memory, type: dba_choice_policy_draft},
            selected_fixed$: {role: attr_memory, type: sys_choice_parameter},
            selected_link$: {role: attr_memory, type: sys_choice_parameter_link},
            editor_active$: {role: attr_scalar, type: sys_bool},
            error$: {role: attr_scalar, type: sys_string},
        } satisfies SpecFields<typeof dba_choice_editor>),
    } satisfies MdModelClassSpec<typeof dba_choice_editor>)
}

export class dba_choice_parameters extends dba_choice_editor {
    static render_form_$(form$: FForm<typeof dba_choice_parameters>) { return renderChoiceEditor$(form$, false) }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1425, description$: "Choice parameters"}),
    } satisfies MdModelClassSpec<typeof dba_choice_parameters>)
}

export class dba_choice_parameter_links extends dba_choice_editor {
    static render_form_$(form$: FForm<typeof dba_choice_parameter_links>) { return renderChoiceEditor$(form$, true) }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1426, description$: "Choice parameter links"}),
    } satisfies MdModelClassSpec<typeof dba_choice_parameter_links>)
}

function availableChoiceClasses$(owner$: Md_root) {
    let root$ = owner$
    while (root$.parent_$ && root$.parent_$.parent_$) root$ = root$.parent_$
    const queue$ = [root$], seen$ = new Set<Md_root>(), result$: Md_root[] = []
    for (const type$ of queue$) {
        if (seen$.has(type$)) continue
        seen$.add(type$)
        queue$.push(...Object.values(type$.children ?? {}))
        if (type$.prototype instanceof md_object || choiceUnionType$(type$)) result$.push(type$)
    }
    return result$
}

function choicePaths$(type$: Md_root, valueType$?: Md_root) {
    const result$: sys_choice_path[] = []
    const visit$ = (current$: Md_root, names$: string[], ancestors$: ReadonlySet<Md_root>) => {
        if (ancestors$.has(current$)) return
        const visited$ = new Set(ancestors$).add(current$)
        for (const field$ of valuesIncludingInherited(current$.fields_$)) {
            if (!field$.value_type$) continue
            const next$ = valueType$ ? choiceSourceType$(field$) : field$.value_type$
            const nextNames$ = [...names$, field$.name$]
            if (next$.prototype instanceof md_persistent || next$.prototype instanceof md_scalars || choiceUnionType$(next$)) {
                if (!valueType$ || choiceTypeAssignable$(next$, valueType$, metadataTypeRoot$(type$))) result$.push(sys_choice_path.adjust_value$({root_type$: type$, path$: metadataPathFromParts$(nextNames$)}))
            } else if (field$ instanceof attr_memory && next$.prototype instanceof md_object) visit$(next$, nextNames$, visited$)
        }
    }
    visit$(type$, [], new Set())
    return result$
}

function setChoiceList$(field$: Pick<sys_ui_f_field_input, "choice_list$">, values$: readonly unknown[]) {
    field$.choice_list$.clear()
    for (const value$ of values$) field$.choice_list$.addLast({value$: value$, presentation$: value$ instanceof sys_choice_target && value$.field$?.root_type$ ? String(value$.field$) : String(value$)})
}

function copyChoiceTarget$(target$: ChoiceTargetInput$) {
    return sys_choice_target.adjust_value$({name$: target$.name$, value_type$: target$.value_type$ ?? null,
        ...target$.field$?.root_type$ ? {field$: {root_type$: target$.field$.root_type$, path$: target$.field$.path$}} : {},
    })
}

function renderChoiceEditor$(form$: FForm<typeof dba_choice_editor>, links$: boolean) {
    const {Form$, path_$, createMaterializedItems_$, use$} = form$
    form$.draft$ = dba_choice_policy_draft.adjust_value$({
        choice_parameters$: [...form$.parameters$.field$.choice_parameters$ ?? []].map(row$ => ({
            parameter$: copyChoiceTarget$(row$.parameter$), list$: row$.list$, value$: row$.value$,
            values$: row$.list$ ? row$.values$ : [],
        })),
        choice_parameter_links$: [...form$.parameters$.field$.choice_parameter_links$ ?? []].map(row$ => ({
            parameter$: copyChoiceTarget$(row$.parameter$), source$: row$.source$ as any,
            scope$: row$.scope$ || "Local", change_mode$: row$.change_mode$ || "Clear",
        })),
    } as any)
    form$.draft$.source_type$ = form$.parameters$.owner_type$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {AddFilter$, AddNamed$, Remove$, Accept$, Cancel$} = createMaterializedItems_$(sys_ui_f_button)
    const {Details$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Target$, Name$, ValueType$, Value$, Values$, Scope$, ChangeMode$, SourceType$, SourcePath$, Error$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Help$} = createMaterializedItems_$(Decoration)
    const {List$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {FixedRows$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.draft$.choice_parameters$>)
    const {LinkRows$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.draft$.choice_parameter_links$>)
    const {FixedName$, FixedValue$, LinkName$, LinkSource$, LinkMode$} = createMaterializedItems_$(sys_ui_f_field)
    const type$ = form$.parameters$.field$.value_type$
    const branches$ = choiceUnionType$(type$) ? expandUnionMemberTypes$(type$, metadataTypeRoot$(form$.parameters$.owner_type$)) : type$ ? [type$] : []
    const targets$ = branches$.filter(branch$ => branch$.prototype instanceof md_object).flatMap(branch$ => choicePaths$(branch$)).map(path$ => sys_choice_target.adjust_value$({
        name$: `Filter.${path$.names_$().join(".")}`, field$: path$,
    }))
    const selected$ = () => links$ ? form$.selected_link$.parameter$ : form$.selected_fixed$.parameter$
    const updateSources$ = () => {
        if (!form$.editor_active$ || !links$) return
        const parameter$ = selected$()
        let valueType$: Md_root
        try { valueType$ = parameter$.type_$() } catch { setChoiceList$(SourcePath$, []); return }
        const paths$ = choicePaths$(form$.draft$.source_type$, valueType$)
        const current$ = form$.selected_link$.source$
        const currentKey$ = current$?.root_type$ === form$.draft$.source_type$ ? current$.names_$().join(".") : undefined
        setChoiceList$(SourcePath$, currentKey$ ? [current$, ...paths$.filter(path$ => path$.names_$().join(".") !== currentKey$)] : paths$)
    }
    const updateTarget$ = () => {
        if (!form$.editor_active$) return
        const parameter$ = selected$()
        setChoiceList$(Target$, [parameter$, ...targets$.filter(target$ => choiceParameterKey$(target$) !== choiceParameterKey$(parameter$))])
        const standard$ = !!parameter$.field$?.root_type$
        if (Name$.visible$ !== !standard$) Name$.visible$ = !standard$
        if (Name$.read_only$ !== standard$) Name$.read_only$ = standard$
        if (ValueType$.read_only$ !== standard$) ValueType$.read_only$ = standard$
        if (ValueType$.visible$ !== !standard$) ValueType$.visible$ = !standard$
        if (links$ && SourceType$.read_only$ !== (form$.selected_link$.scope$ === "Local")) SourceType$.read_only$ = form$.selected_link$.scope$ === "Local"
        if (!links$) {
            if (Value$.visible$ !== !form$.selected_fixed$.list$) Value$.visible$ = !form$.selected_fixed$.list$
            if (Values$.visible$ !== form$.selected_fixed$.list$) Values$.visible$ = form$.selected_fixed$.list$
        }
        if (links$ && form$.selected_link$.scope$ === "Local" && form$.draft$.source_type$ !== form$.parameters$.owner_type$) form$.draft$.source_type$ = form$.parameters$.owner_type$
        try {
            const valueType$ = parameter$.type_$()
            if (Value$.type_restriction$ !== valueType$) Value$.type_restriction$ = valueType$
            if (Values$.type_restriction$ !== valueType$) Values$.type_restriction$ = valueType$
            if (!links$) {
                try { validateChoiceValue$(valueType$, form$.selected_fixed$.value$) } catch {
                    form$.selected_fixed$.value$ = valueType$.prototype instanceof md_persistent ? valueType$.empty_value_$ : valueType$.adjust_value$()
                }
            }
        } catch { /* A newly added named parameter is validated when its type is selected. */ }
        updateSources$()
    }
    setChoiceList$(Target$, targets$)
    setChoiceList$(Scope$, ["Local", "Root", "Form"])
    setChoiceList$(ChangeMode$, ["Clear", "DontChange"])
    setChoiceList$(SourceType$, availableChoiceClasses$(form$.parameters$.owner_type$).filter(type$ => type$.prototype instanceof md_object))
    setChoiceList$(ValueType$, [...new Set([
        ...Object.values(md_object.parent_$?.children ?? {}).filter(type$ => type$.prototype instanceof md_scalars || choiceUnionType$(type$)),
        ...availableChoiceClasses$(form$.parameters$.owner_type$).filter(type$ => type$.prototype instanceof md_persistent || choiceUnionType$(type$)),
    ])])
    if (links$) use$(LinkRows$.path$.current_data$!)(row$ => {
        form$.selected_link$ = row$ ?? sys_choice_parameter_link.adjust_value$({})
        form$.editor_active$ = !!row$
        if (row$?.source$?.root_type$) form$.draft$.source_type$ = row$.source$.root_type$
    })
    else use$(FixedRows$.path$.current_data$!)(row$ => {
        form$.selected_fixed$ = row$ ?? sys_choice_parameter.adjust_value$({})
        form$.editor_active$ = !!row$
    })
    use$(path_$.selected_fixed$.parameter$, path_$.selected_fixed$.list$, path_$.selected_fixed$.parameter$.value_type$, path_$.selected_link$.parameter$, path_$.selected_link$.parameter$.value_type$, path_$.draft$.source_type$, path_$.selected_link$.scope$, path_$.editor_active$)(updateTarget$)
    const selectFixed$ = (entry$: sys_choice_parameter) => { FixedRows$.current_row$ = form$.draft$.choice_parameters$.addLast(entry$); form$.modified$ = true }
    const selectLink$ = (parameter$: sys_choice_target) => {
        const sources$ = choicePaths$(form$.draft$.source_type$, parameter$.type_$())
        const entry$ = sys_choice_parameter_link.adjust_value$({parameter$, source$: sources$[0], scope$: "Local", change_mode$: "Clear"})
        LinkRows$.current_row$ = form$.draft$.choice_parameter_links$.addLast(entry$)
        form$.modified$ = true
    }
    const add$ = (named$: boolean) => {
        try {
            const parameter$ = named$ ? sys_choice_target.adjust_value$({name$: "CustomParameter", value_type$: sys_string}) : targets$[0]
            if (!parameter$) throw new Error("This choice source has no supported filter fields")
            if (links$) selectLink$(parameter$)
            else {
                const valueType$ = parameter$.type_$()
                selectFixed$(sys_choice_parameter.adjust_value$({parameter$, list$: false, value$: valueType$.prototype instanceof md_persistent ? valueType$.empty_value_$ : valueType$.adjust_value$()}))
            }
            form$.error$ = ""
        } catch (error$) { form$.error$ = error$ instanceof Error ? error$.message : String(error$) }
    }
    form$.accept_dialog_$ = async () => {
        if (await form$.finish_input_validation_$() === false) return false
        try {
            validateChoicePolicy$(choicePolicyFromDraft$(form$.draft$), form$.parameters$.owner_type$)
            return form$.close$(form$.draft$, {skip_before_close$: true})
        } catch (error$) {
            form$.error$ = error$ instanceof Error ? error$.message : String(error$)
            return false
        }
    }
    use$(path_$.error$)(error$ => { Error$.visible$ = !!error$ })
    const removeSelected$ = () => {
        const table$ = links$ ? LinkRows$ : FixedRows$
        const row$ = table$.current_row$
        if (!row$) return
        row$.delete()
        form$.modified$ = true
        table$.update_$()
    }
    const parameterPath$ = links$ ? path_$.selected_link$.parameter$ : path_$.selected_fixed$.parameter$
    Help$.title$ = links$
        ? "Select a parameter and a compatible source field. Local refers to this object or row. Root declares the required containing object class. Clear resets dependent fields in this occurrence and in rows or embedded objects linked to the changed root or form field. DontChange keeps the value. Cancel discards this draft."
        : "Choose a standard filter field or add a typed named parameter. Named parameters are kept for custom consumers. Quick choice ignores unsupported parameters. Any local field policy replaces both attribute collections. Cancel discards this draft."
    Help$.title$ += ` Attribute ${form$.parameters$.owner_type$.name}.${form$.parameters$.field$.name$}.`
    return <Form$ auto_title$={false} class_name$={styles.editor} title$={links$ ? "Choice parameter links" : "Choice parameters"}>
        <Commands$ auto_fill$={false} hide_all_actions$>
            <AddFilter$ command$={sys_ui_form_command.adjust_value$({title$: "Add filter", action$: () => add$(false)})}/>
            <AddNamed$ command$={sys_ui_form_command.adjust_value$({title$: "Add named parameter", action$: () => add$(true)})}/>
            <Remove$ enabled$={path_$.editor_active$} command$={sys_ui_form_command.adjust_value$({title$: "Remove", action$: removeSelected$})}/>
            <Accept$ command$={sys_ui_form_command.adjust_value$({title$: "OK", action$: form$.accept_dialog_$})}/>
            <Cancel$ command$={sys_ui_form_command.adjust_value$({title$: "Cancel", action$: () => form$.close$(undefined, {skip_before_close$: true})})}/>
        </Commands$>
        <Help$ class_name$={styles.help}/>
        <Error$ visible$={!!form$.error$} title$="Validation" data_path$={path_$.error$} read_only$/>
        {links$ ? <LinkRows$ read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={styles.rows} data_path$={path_$.draft$.choice_parameter_links$}>
            <LinkName$ data_path$={LinkRows$.rowPath_$.parameter$} title$="Parameter"/>
            <LinkSource$ data_path$={LinkRows$.rowPath_$.source$} title$="Source"/>
            <LinkMode$ data_path$={LinkRows$.rowPath_$.change_mode$} title$="Value change"/>
        </LinkRows$> : <FixedRows$ read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={styles.rows} data_path$={path_$.draft$.choice_parameters$}>
            <FixedName$ data_path$={FixedRows$.rowPath_$.parameter$} title$="Parameter"/>
            <FixedValue$ data_path$={FixedRows$.rowPath_$.value$} title$="Value"/>
        </FixedRows$>}
        <Details$ class_name$={styles.details} visible$={path_$.editor_active$}>
            <Target$ title$="Standard filter" data_path$={parameterPath$} list_choice_mode$ on_choice_processing$={event$ => {
                if (!(event$.selected_value$ instanceof sys_choice_target)) throw new Error("Invalid choice parameter target")
                event$.selected_value$ = copyChoiceTarget$(event$.selected_value$)
            }}/>
            <Name$ title$="Parameter name" data_path$={parameterPath$.name$}/>
            <ValueType$ title$="Named parameter type" data_path$={parameterPath$.value_type$} list_choice_mode$/>
            {links$ ? <>
                <Scope$ title$="Source scope" data_path$={path_$.selected_link$.scope$} list_choice_mode$/>
                <SourceType$ title$="Source class" data_path$={path_$.draft$.source_type$} list_choice_mode$/>
                <SourcePath$ title$="Source field" data_path$={path_$.selected_link$.source$} list_choice_mode$/>
                <ChangeMode$ title$="Value change" data_path$={path_$.selected_link$.change_mode$} list_choice_mode$/>
            </> : <>
                <List$ title$="Use a list" data_path$={path_$.selected_fixed$.list$}/>
                <Value$ title$="Value" data_path$={path_$.selected_fixed$.value$}/>
                <Values$ title$="Values" data_path$={path_$.selected_fixed$.values$}/>
            </>}
        </Details$>
    </Form$>
}

export async function editChoicePolicy$(field$: attr_field, ownerType$: Md_root, links$: boolean, owner$: unknown) {
    const Editor$ = links$ ? dba_choice_parameter_links : dba_choice_parameters
    const result$ = await Editor$.open_$({field$: field$, owner_type$: ownerType$, owner$,
        window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
        view_mode$: ui_enum_form_view_mode.floating$,
    } as ChoiceEditorParameters$)
    return result$ instanceof dba_choice_policy_draft ? choicePolicyFromDraft$(result$) : undefined
}
