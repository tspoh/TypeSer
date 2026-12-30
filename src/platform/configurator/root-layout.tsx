import {numberingCodeType$} from "src/platform/configurator/document-numbering";
import {PostingDraft$, acceptsRecorder$, defaultPostingRegisters$} from "src/platform/configurator/posting-registers"
import {postingField$} from "src/platform/runtime/persistent-standard-commands"
import {isRecorderRegister$} from "src/platform/metadata/recorder-register"
import {deletionModes$, writingModes$} from "src/platform/metadata/document-records"
import {ui_enum_row_actions_show_type} from "src/platform/ui/model/ui-enums";
import {folderCatalog$, referenceChoiceAttribute$} from "src/platform/metadata/hierarchy"
import {formApplicationContext$} from "src/platform/runtime/application-context";
import {fieldIndexBytes$} from "src/platform/configurator/field-indexing";
import {isRepresentationField$, representationFieldError$} from "src/platform/runtime/reference-presentation-policy";
import contentCopy from "@iconify-icons/mdi/content-copy";
import {editChoicePolicy$} from "src/platform/configurator/choice-editors";
import addIcon from "@iconify-icons/mdi/plus";
import addGroupIcon from "@iconify-icons/mdi/folder-plus-outline";
import delIcon from "@iconify-icons/mdi/delete-outline";
import folderIcon from "@iconify-icons/mdi/folder-multiple";
import fileTree from "@iconify-icons/mdi/file-tree";
import valuesIcon from "@iconify-icons/mdi/format-list-numbered";
import moveDownIcon from "@iconify-icons/mdi/arrow-down";
import moveUpIcon from "@iconify-icons/mdi/arrow-up";
import circleSmallIcon from "@iconify-icons/mdi/circle-small";
import questionIcon from "@iconify-icons/mdi/question-mark";
import rerenderAllIcon from "@iconify-icons/mdi/refresh";
import saveToPgIcon from "@iconify-icons/mdi/database-arrow-down-outline";
import saveToTsIcon from "@iconify-icons/mdi/language-typescript";
import saveSitesIcon from "@iconify-icons/mdi/web-sync";
import lockInterfaceIcon from "@iconify-icons/mdi/monitor-lock";
import {Icon} from "@iconify/react/offline";
import {type DragEvent, type ReactNode, useEffect, useReducer} from "react";
import type {MdJsonInstance, MdModelClassSpec, SpecChildren, SpecFields, SpecStatic} from "src/platform/types/types";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import type {FForm, MaterializedRuntimeFormItem, RuntimeFormItem, RuntimeTreeCell} from "src/platform/ui/contracts/types-ui";
import {subsystemPicture$, subsystemPictures$} from "src/platform/metadata/subsystem-pictures"
import {identifierCaption$, nameRepresentation$} from "src/platform/metadata/metadata-representations";
import {isCommandListTarget$, commandTrigger$, commandFieldAccepts$} from "src/platform/metadata/configuration-commands";
import {isValidRecorderType$} from "src/platform/metadata/recorder-register";
import {isMasterDimensionEligible$} from "src/platform/metadata/independent-info-register";
import {attr_list_wrapper as RuntimeAttrList, attr_table_wrapper as RuntimeAttrTable, type attr_tree_wrapper as RuntimeAttrTree, type attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
import {
    attr_collection_list,
    attr_data_path,
    attr_dynamic_view,
    attr_field,
    supportsRequiredField$,
    supportsDimensionCheck$,
    standardFieldRequiredByDefault$,
    type Attr_field,
    attr_memory,
    attr_table,
    attr_tree,
    attr_memory_union,
    attr_memory_union_list,
    attr_persistent,
    attr_ref,
    attr_ref_list,
    attr_ref_union,
    attr_ref_union_list,
    attr_register_resource,
    attr_scalar,
    attr_scalar_list,
    attr_standard,
    attr_type,
    attr_type_list,
    attr_scalar_ref_union,
    attr_scalar_ref_union_list,
    attr_unknown,
    md_accounting_register,
    md_accumulation_register,
    md_blob,
    md_boolean,
    md_catalog,
    md_command,
    metadataFieldId$, md_command_group, md_document_numerator, sys_document_codes_periodicity, sys_codes_periodicity, md_template, md_style,
    sys_command_group, sys_command_group_category,
    md_characteristic_type_plan,
    md_chart_of_accounts,
    md_exchange_plan,
    md_document,
    md_enum,
    md_form,
    md_info_register,
    md_independent_info_register,
    md_metadata, md_object, md_memory_object,
    md_memory_union,
    md_number,
    md_persistent,
    md_ref_union,
    md_root,
    type Md_root,
    md_scalars,
    md_settings,
    md_site,
    md_string,
    md_subsystem,
    md_temporal,
    md_trigger,
    md_turnover_register,
    md_scalar_ref_union,
    md_union,
    sys_bool,
    sys_bool_null,
    sys_account_type,
    sys_accounting_record_type,
    sys_data_time,
    sys_integer,
    sys_uuid,
    sys_info_register_field_kind, sys_info_register_periodicity,
    isSharedScalar$,
    sys_pg_name,
    sys_pg_name_dollar,
    sys_string,
    sys_string100,
    sys_timestamp, sys_exchange_number, sys_enum,
    sys_trigger_type,
    sys_number_mode,
    value_list_item_any,
} from "src/platform/metadata/metadata";
import {STORE_PATH, MAX_PREDEFINED_REF$, standardAttributeIds} from "src/platform/core/constants";
import {invalidateUI} from "src/platform/runtime/globals";
import {
    FormAddon,
    FormDiv,
    sys_ui_f_button,
    sys_ui_f_field,
    sys_ui_f_field_check_box,
    sys_ui_f_field_input,
    sys_ui_f_group_command_bar,
    sys_ui_f_group_page,
    sys_ui_f_group_pages,
    sys_ui_form_command,
    sys_ui_f_tree_view,
    sys_ui_picture
} from "src/platform/ui/model/ui-items";
import {initMetadata} from "src/platform/metadata/metadata-init";
import {Tree, type Row} from "src/platform/metadata/impl-tree";
import {RuntimeItem} from "src/platform/ui/form/runtime-form";
import {Ref, isRef$, refTarget$} from "src/platform/runtime/impl-ref";
import {DecorationJSX} from "src/platform/ui/field/decoration/DecorationJSX";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {includesSiteList$, isConfigurationApplicationUser$} from "src/platform/configurator/site-policy";
import "@fontsource/roboto/700.css";
import styles from "src/platform/configurator/root-layout.module.css";
import {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {doQueryBox$} from "src/platform/ui/form/system-forms";
import {ui_enum_form_item_addition_type, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_question_dialog_mode} from "src/platform/ui/model/ui-enums";
import {
    discardConfiguratorChild,
    discardConfiguratorInstanceField,
    projectConfiguratorChild,
    projectConfiguratorInstanceField,
    projectConfiguratorUnionTypes,
    refreshConfiguratorInstanceFieldDescriptor,
    renameConfiguratorInstanceField,
    setConfiguratorChildActive,
    setConfiguratorInstanceFieldActive,
    syncConfiguratorInstanceFields,
} from "src/platform/configurator/metadata-projection";
import {AccountingDesign$, type AccountingDesignHost$, accountingDefaults$} from "src/platform/configurator/accounting-design"
import {AccountingEditor$} from "./accounting-editor"
import {isAccountingRegister$, isChartOfAccounts$} from "src/platform/metadata/accounting-register"
import {ExchangeContentDraft$} from "src/platform/configurator/exchange-content"
import {ExchangeContentEditor$} from "src/platform/configurator/exchange-content-editor"
import {readExchangeSource$, saveConfigurationToTs, saveSitesToTs} from "src/platform/configurator/save-to-ts";
import {saveConfigurationToMarkdown$} from "src/platform/configurator/save-to-md";
import {saveConfigurationToPg} from "src/platform/configurator/save-to-pg";
import {ConfigurationSaveError$} from "src/platform/configurator/save-to-pg";
import {firstStartNavigation$,firstStartPublication$} from "src/platform/configurator/quick-start-publication";
import {triggerHandlerSourcePath$, triggerKind$, triggerSqlFileName$} from "src/platform/configurator/trigger-source";
import {md_api_service, md_api_operation, md_api_resource} from "src/platform/metadata/api-service";
import {compactPredefinedRef$} from "src/platform/core/guid";
import {fetchPost} from "src/platform/auth/pre-helpers";
import {Div} from "src/platform/ui/common/DIv";
import {openDynamicViewProperties$} from "src/platform/query/dynamic-view-form";
import {md_dynamic_view} from "src/platform/query/dynamic-view";
import {md_report} from "src/platform/query/report-metadata";
import {openSkdReportDesigner$, applyReportDraft$, balanceOverrides$, type SkdReportDraftDto$} from "src/platform/configurator/skd-report-editor";
import {normalizeReportSchema$} from "src/platform/skd/schema-compiler";
import {independentInfoRegisterFieldError$, independentRegisterPeriodicity$} from "src/platform/metadata/independent-info-register";

type MetadataSaveRow = Parameters<NonNullable<Parameters<typeof saveConfigurationToTs>[2]>>[0]

type SourceLinkProps = {
    dataPath$: any
    refresh$?: string
    actions$?: ReactNode
    title$?: string
    showCopy$?: boolean
}

import {StylePreview} from "./style-preview"
import {SiteNavigationPreviewPanel} from "./site-navigation-preview-panel"
import {TemplateDebug} from "src/platform/spreadsheet/template-debug"

type MetadataData = Md_root | md_root

type MetadataPropertiesProps = {
    accountingHost$: AccountingDesignHost$
    dataRow$: Row<dba_metadata_row>
    metadataGroupTokens: ReadonlySet<Md_root>
    onClassNameChange$: () => void
    onTypeOpening$: (target$: Md_root) => void
    onMetadataRowOpening$: (target$: Row<dba_metadata_row>) => void
}

function isMetadataClassToken(dataPath$: MetadataData): dataPath$ is Md_root {
    return dataPath$ === md_root ||
        typeof dataPath$ === "function" && dataPath$.prototype instanceof md_root
}

function PostingEditor$({draft$, types$, readOnly$, changed$}: {
    draft$: PostingDraft$, types$: readonly Md_root[], readOnly$: boolean, changed$: () => void
}) {
    const [, refresh] = useReducer(n$ => n$ + 1, 0)
    const candidates$ = types$.filter(isRecorderRegister$).filter(r$ => acceptsRecorder$(r$, draft$.document$))
    const defaults$ = defaultPostingRegisters$(candidates$)
    const previous$ = draft$.original$ ?? defaults$
    const selected$ = draft$.registers$ ?? defaults$
    const update$ = (list$?: typeof selected$) => {
        draft$.registers$ = list$
        refresh()
        changed$()
    }
    const move$ = (index$: number, offset$: number) => {
        const list$ = [...selected$]
        list$.splice(index$ + offset$, 0, ...list$.splice(index$, 1))
        update$(list$)
    }
    const removed$ = previous$.filter(r$ => !selected$.includes(r$))
    return <fieldset disabled={readOnly$}>
        <legend>Posting registers</legend>
        <label><input type="checkbox" checked={!!draft$.registers$}
            onChange={event$ => update$(event$.target.checked ? [...defaults$] : undefined)}/> Use an explicit list</label>
        {!draft$.registers$ && <p>All eligible accounting registers are included automatically.</p>}
        {draft$.registers$ && !selected$.length && <p>Posting events only. No automatic register writes or cleanup.</p>}
        {[...selected$, ...candidates$.filter(r$ => !selected$.includes(r$))].map((register$, index$) => {
            const chosen$ = index$ < selected$.length
            const name$ = register$.name$ || register$.name
            return <div key={name$}>
                <label><input type="checkbox" checked={chosen$} disabled={!draft$.registers$}
                    onChange={() => update$(chosen$ ? selected$.filter(r$ => r$ !== register$) : [...selected$, register$])}/>
                    {name$}{chosen$ && !previous$.includes(register$) ? " (added)" : ""}
                    {!candidates$.includes(register$) ? " (unavailable)" : ""}</label>
                {chosen$ && draft$.registers$ && <>
                    <button type="button" disabled={!index$} aria-label={"Move up " + name$} onClick={() => move$(index$, -1)}>↑</button>
                    <button type="button" disabled={index$ === selected$.length - 1} aria-label={"Move down " + name$} onClick={() => move$(index$, 1)}>↓</button>
                </>}
            </div>
        })}
        {!!removed$.length && <p>Excluded registers retain existing records. Review cancellation of older documents for {removed$.map(r$ => r$.name$ || r$.name).join(", ")}.</p>}
    </fieldset>
}

function MetadataProperties(this: RuntimeItem<any>, {
    dataRow$,
    metadataGroupTokens,
    onClassNameChange$,
    onTypeOpening$,
    onMetadataRowOpening$,
    accountingHost$,
}: MetadataPropertiesProps) {
    const dataPath$ = dataRow$.md$
    const form$ = this.form$ as FForm<Form>;
    const isClassToken = isMetadataClassToken(dataPath$)
    const currentRow = form$.items$.MetadataTree.current_data$ as Row<dba_metadata_row>
    const isValueRow = currentRow.parentRow?.md$ === values || isPredefinedValue(currentRow.md$)
    const isCommandRow = currentRow.parentRow?.md$ === commands
    const fieldOwnerCandidate$ = currentRow.md$ instanceof attr_field &&
        (currentRow.parentRow?.md$ === attr_field || currentRow.parentRow?.md$ === standard)
        ? currentRow.parentRow.parentRow?.md$
        : undefined
    const isFormField$ = fieldOwnerCandidate$ !== undefined && isMetadataClassToken(fieldOwnerCandidate$) &&
        (fieldOwnerCandidate$ === md_form || fieldOwnerCandidate$.prototype instanceof md_form)
    const classToken = isClassToken ? dataPath$ as Md_root : dataPath$.metadata_$
    const isFormClass = classToken === md_form || classToken.prototype instanceof md_form
    const classSourcePath$ = "" + classToken.src_path_$
    const committedTriggerName$ = dataPath$ instanceof md_trigger || dataPath$ instanceof md_api_operation
        ? Object.entries(classToken.values_$).find(([, value$]) => value$ === dataPath$)?.[0]
        : undefined
    const sourcePath$ = dataPath$ instanceof md_trigger || dataPath$ instanceof md_api_operation
        ? committedTriggerName$
            ? triggerHandlerSourcePath$(classSourcePath$, committedTriggerName$, triggerKind$(dataPath$))
            : ""
        : classSourcePath$
    const typeUsages$ = metadataTypeUsages(form$.parameters$.configuration, classToken, form$.metadata_tree$)
    const previousTypeUsersMenu$ = form$.items$.TypeUsersMenu$ as
        MaterializedRuntimeFormItem<typeof sys_ui_f_group_command_bar> | undefined
    if (previousTypeUsersMenu$) {
        for (const [name$, item$] of Object.entries(form$.items$)) {
            const child$ = item$ as MaterializedRuntimeFormItem<typeof sys_ui_f_button>
            if (child$.parent$ !== previousTypeUsersMenu$ ||
                child$.metadata_$ !== sys_ui_f_button && !(child$.metadata_$.prototype instanceof sys_ui_f_button)) continue
            delete form$.items$[name$]
        }
    }
    const {TypeUsersMenu$} = form$.createMaterializedItems_$(sys_ui_f_group_command_bar)
    TypeUsersMenu$.class_name$ = styles.typeUsersMenu
    TypeUsersMenu$.title$ = `Types using ${String(classToken)}`
    TypeUsersMenu$.auto_fill$ = false
    const typeUserButtons$ = form$.createMaterializedItems_$(sys_ui_f_button)
    for (const [index$, {owner$, fieldName$, fieldRow$}] of typeUsages$.entries()) {
        const TypeUserButton$ = typeUserButtons$[`TypeUsersMenu$TypeUser${index$}$`]
        const typeName$ = owner$.name$ || owner$.name
        const title$ = `${typeName$.endsWith("$") ? typeName$.slice(0, -1) : typeName$}/${displayMetadataName(fieldName$)}`
        TypeUserButton$.parent$ = TypeUsersMenu$
        ;(TypeUserButton$ as typeof TypeUserButton$ & {item_order_$: number}).item_order_$ = index$
        TypeUserButton$.title$ = title$
        TypeUserButton$.tooltip$ = title$
        TypeUserButton$.only_in_all_actions$ = true
        TypeUserButton$.command$ = sys_ui_form_command.adjust_value$({action$: () => onMetadataRowOpening$(fieldRow$)})
    }
    const typeUsersMenu$ = typeUsages$.length
        ? <TypeUsersMenu$/>
        : undefined
    const sourceLink = <SourceLink key={sourcePath$} dataPath$={sourcePath$} actions$={typeUsersMenu$}/>
    if (isClassToken && metadataGroupTokens.has(dataPath$)) {
        return <>{sourceLink}</>
    }
    const hierarchy: Md_root[] = []
    let currentClass = classToken
    while (true) {
        hierarchy.push(currentClass)
        if (currentClass === md_root) break
        currentClass = Object.getPrototypeOf(currentClass) as Md_root
    }
    hierarchy.reverse()

    const fieldsByName = new Map<string, { field: attr_field, owner: Md_root }>()
    const isStandardFieldRow = currentRow.parentRow?.md$ === standard
    const triggerGroupRow$ = dataPath$ instanceof md_trigger && dataRow$.parentRow?.md$ === md_trigger
        ? dataRow$.parentRow
        : undefined
    const triggerOwnerCandidate$ = triggerGroupRow$?.parentRow?.md$
    const isSubTrigger$ = triggerOwnerCandidate$ !== undefined &&
        triggerOwnerCandidate$ !== form$.parameters$.configuration &&
        isMetadataClassToken(triggerOwnerCandidate$)
    const globalTrigger$ = dataPath$ instanceof md_trigger && (
        dataPath$.trigger_type$ === sys_trigger_type.on_client_application_start$ ||
        dataPath$.trigger_type$ === sys_trigger_type.on_user_request$ ||
        dataPath$.trigger_type$ === sys_trigger_type.on_configuration_saved$ ||
        dataPath$.trigger_type$ === sys_trigger_type.on_configuration_pre_policies$ ||
        dataPath$.trigger_type$ === sys_trigger_type.custom_trigger$ || dataPath$.trigger_type$ === sys_trigger_type.before_view$)
    const skipPropertyField$ = (field$: attr_field) => {
        if (isClassToken && currentRow.accounting_design$ &&
            field$.name$ in {chart_of_accounts$: 1, ext_dimension_types_plan$: 1}) return true
        if (field$.name$ in {navigation_text$: 1}) return isClassToken
            ? ![md_form, md_command, md_catalog, md_document, md_report, md_characteristic_type_plan, md_chart_of_accounts, md_exchange_plan, md_info_register, md_independent_info_register, md_accumulation_register, md_turnover_register, md_accounting_register].some(type$ => classToken.prototype instanceof type$)
            : !(dataPath$ instanceof md_subsystem)
        if (isClassToken && classToken.prototype instanceof md_style && !(field$.name$ in {name$: 1, sites$: 1, css_text$: 1})) return true
        if ((dataPath$ instanceof md_api_operation || dataPath$ instanceof md_api_resource) && field$.name$ in {service$: 1}) return true
        if (dataPath$ instanceof md_api_operation && !dataPath$.annotations_enabled$ &&
            field$.name$ in {read_only$: 1, destructive$: 1, idempotent$: 1, open_world$: 1}) return true
        if (dataPath$ instanceof md_settings && field$.name$ in {predefined_name$: 1, description$: 1}) return true
        if (isClassToken && (dataPath$ === md_enum || dataPath$.prototype instanceof md_enum) &&
            field$.name$ in {presentation_template$: true}) return true
        if (field$.name$ in {parent$: true} && !(isValueRow &&
            (dataPath$ instanceof md_catalog || dataPath$ instanceof md_characteristic_type_plan || dataPath$ instanceof md_chart_of_accounts))) return true
        if (field$.name$ in {stored_data$: true} && !isFormField$) return true
        if (field$.name$ in {required$: true} && dataPath$ instanceof attr_field &&
            !showRequiredSetting$(dataPath$, fieldOwnerCandidate$)) return true
        if (field$.name$ in {info_register_kind$: true}) {
            if (dataPath$ instanceof attr_standard) return true
            const owner$ = dataRow$.parentRow?.parentRow?.md$
            if (!isMetadataClassToken(owner$ as MetadataData) ||
                !((owner$ as Md_root).prototype instanceof md_independent_info_register)) return true
        }
        if (field$.name$ in {deny_incomplete_values$: true}) {
            const owner$ = dataRow$.parentRow?.parentRow?.md$
            return !(dataPath$ instanceof attr_field) || !isMetadataClassToken(owner$ as MetadataData) ||
                !supportsDimensionCheck$(dataPath$, owner$ as Md_root)
        }
        if (field$.name$ in {master$: true, main_filter$: true}) {
            if (!(dataPath$ instanceof attr_field) || dataPath$ instanceof attr_standard) return true
            const owner$ = dataRow$.parentRow?.parentRow?.md$
            if (!isMetadataClassToken(owner$ as MetadataData) ||
                !((owner$ as Md_root).prototype instanceof md_independent_info_register) ||
                dataPath$.info_register_kind$ !== sys_info_register_field_kind.dimension$ ||
                field$.name$ in {master$: true} && !isMasterDimensionEligible$(dataPath$)) return true
        }
        if (field$.name$ in {use_for$: 1} && (!(dataPath$ instanceof attr_field) || dataPath$ instanceof attr_standard ||
            !fieldOwnerCandidate$ || !isMetadataClassToken(fieldOwnerCandidate$) || !folderCatalog$(fieldOwnerCandidate$))) return true
        if (field$.name$ in {choice_folders_and_items$: 1} && dataPath$ instanceof attr_field && !referenceChoiceAttribute$(dataPath$)) return true
        if (field$.name$ in {main_folder_form$: 1, main_folder_choice_form$: 1} &&
            (!isFormClass || !folderCatalog$((classToken as typeof md_form).owner$))) return true
        const formOwner$ = isFormClass ? (classToken as typeof md_form).owner$ : undefined
        if (isClassToken && (!isFormClass || !(formOwner$?.prototype instanceof md_persistent)) &&
            field$.name$ in {main_list_form$: true, main_choice_form$: true}) return true
        if (isClassToken && (!isFormClass || !(formOwner$?.prototype instanceof md_persistent || formOwner$?.prototype instanceof md_memory_object || formOwner$?.prototype instanceof md_report)) &&
            field$.name$ in {main_object_form$: true}) return true
        if (isValueRow && field$.name$ in {ref$: true}) return true
        if (isCommandRow && field$.name$ in {associated_table$: true}) return true
        if (isStandardFieldRow && field$.name$ in {code$: true}) return true
        if ((isSubTrigger$ || globalTrigger$) && field$.name$ in {event_source$: true}) return true
        if (dataPath$ instanceof md_trigger &&
            dataPath$.trigger_type$ !== sys_trigger_type.custom_trigger$ &&
            field$.name$ in {in_type$: true, out_type$: true}) return true
        return false
    }
    for (const md of hierarchy) {

        if (!Object.hasOwn(md, "spec_$")) continue
        const confFields = isClassToken
            ? md.spec_$.staticFields_conf$ ?? {}
            : md.spec_$.instanceFields_conf$ ?? {}
        const materializedFields = isClassToken
            ? (md as any).static_fields_$ as Record<string, attr_field>
            : md.fields_$ as Record<string, attr_field>
        for (const name of Object.keys(confFields)) {
            const field = materializedFields[name]
            if (!field) throw new Error(`Missing materialized field ${md.name}.${name}`)
            if ((field.name$ in {schema_name$: 1} && md === md_metadata) || skipPropertyField$(field)) continue
            fieldsByName.set(name, {field, owner: md})
        }
    }
    const currentRowPath = form$.items$.MetadataTree.path$.current_data$!.editable_md_$
    const fields = [...fieldsByName.values()].map(({field, owner}) => {
        if (!isClassToken && (dataPath$ instanceof md_trigger || dataPath$ instanceof md_api_operation) && field.name$ in {handler$: true}) {
            const triggerSourceName$ = committedTriggerName$ ?? dataPath$.predefined_name$
            return <SourceLink
                key={`metadata-field-${dataRow$.id}-${field.name$}`}
                dataPath$={sourcePath$}
                title$={triggerSqlFileName$(triggerSourceName$, triggerKind$(dataPath$))}
                showCopy$={false}
            />
        }
        if (isClassToken && classToken.prototype instanceof md_style && field.name$ in {css_text$: 1}) {
            const style$ = classToken as typeof md_style
            return <StylePreview key={`style-${dataRow$.id}`} cssText={style$.css_text$}
                onChange={text$ => {Object.assign(style$, {css_text$: text$}); markChangedUpward(currentRow)}}
                onCommit={onClassNameChange$}/>
        }
        return confField(
            form$,
            currentRowPath,
            field,
            owner,
            currentRow,
            onClassNameChange$,
            onTypeOpening$,
            onMetadataRowOpening$,
        )
    })
    if (currentRow.md$ instanceof attr_field &&
        (currentRow.parentRow?.md$ === attr_field || currentRow.parentRow?.md$ === standard)) {
        fields.unshift(confRoleField(form$, currentRowPath))
    }
    if (isClassToken && (dataPath$ === md_union || dataPath$.prototype instanceof md_union)) {
        fields.push(confUnionTypesField(
            form$,
            form$.items$.MetadataTree.path$.current_data$!.types$,
            currentRow,
            dataPath$,
            onClassNameChange$,
        ))
    }
    return <>
        {sourceLink}
        {isClassToken && dataPath$.prototype instanceof md_template && <TemplateDebug template={dataPath$ as typeof md_template}/>}
        {isClassToken && classToken.prototype instanceof md_report && <div style={{margin: "6px 0"}}>
            <button type="button" onClick={() => {
                void (async () => {
                    const rawSchema = (currentRow.skd_schema_draft$ ?? (classToken as typeof md_report).build_schema$?.() ?? {}) as Record<string, any>
                    const rootRow$ = form$.metadata_tree$.firstRow
                    const isTreeDirty = Boolean(rootRow$?.changed$)
                    if (isTreeDirty) {
                        void doQueryBox$("Save or discard pending metadata changes before editing the SKD schema.", ui_enum_question_dialog_mode.ok$, undefined, undefined, "SKD Report Designer")
                        return
                    }
                    let pgVersion = Number((formApplicationContext$(form$)?.init$ as {pg_version?: number} | undefined)?.pg_version ?? rawSchema.pgVersion ?? 1)
                    try {
                        const probe = await fetch("/api/dba/skd-describe", {
                            method: "POST",
                            headers: {"Content-Type": "application/json"},
                            body: JSON.stringify({
                                draftId: "init-probe",
                                seq: 0,
                                language: "sql",
                                queryText: "SELECT 1 AS _v",
                                queryHash: "init",
                            }),
                        })
                        if (probe.ok) {
                            const probeJson = await probe.json() as {pgVersion?: number; currentPgVersion?: number}
                            const serverVer = Number(probeJson.currentPgVersion ?? probeJson.pgVersion)
                            if (Number.isFinite(serverVer) && serverVer > 0) pgVersion = serverVer
                        }
                    } catch {
                        // Fall back to init metadata pg_version
                    }
                    const canonicalSchema = normalizeReportSchema$(rawSchema, classToken.name, classToken.description$ || classToken.name)
                    const initialDto: SkdReportDraftDto$ = {
                        reportCode: canonicalSchema.reportCode,
                        reportName: canonicalSchema.reportName || classToken.description$ || classToken.name,
                        pgVersion,
                        queryLanguage: canonicalSchema.queryLanguage,
                        queryText: canonicalSchema.queryText,
                        autoFill: canonicalSchema.autoFill,
                        useQueryGroupIfPossible: canonicalSchema.useQueryGroupIfPossible,
                        recordKeyFields: [...canonicalSchema.recordKeyFields],
                        fields: canonicalSchema.fields.map((f, idx) => ({
                            ...f,
                            logicalId: f.logicalId || idx + 1,
                            ordinal: f.ordinal || idx + 1,
                        })),
                        folders: (canonicalSchema.folders ?? []).map(f => ({
                            dataPath: f.name,
                            title: f.title,
                            parent: f.parent ?? null,
                        })),
                        parameters: canonicalSchema.parameters.map(p => ({
                            name: p.name,
                            title: p.title ?? p.name,
                            valueType: p.valueType ?? p.typeName ?? p.domain ?? p.scalarKind,
                            scalarKind: p.scalarKind,
                            required: Boolean(p.required),
                            defaultValue: p.defaultValue?.raw ?? null,
                        })),
                        totalFields: canonicalSchema.totalFields.map(tf => ({
                            dataPath: tf.dataPath ?? tf.name,
                            expression: tf.expression,
                            groups: tf.scope && tf.scope !== "*" ? [tf.scope] : [],
                        })),
                        variants: canonicalSchema.variants.map(v => {
                            const s = v.settings
                            const struct = Array.isArray(s.structure) && s.structure.length > 0
                                ? structuredClone(s.structure)
                                : s.pivot && s.pivot.rowField && s.pivot.colField
                                    ? [{
                                        id: "pivot_1",
                                        name: "Pivot",
                                        kind: "table" as const,
                                        groupFields: [],
                                        detailMode: "aggregated" as const,
                                        selection: s.selection ?? [],
                                        order: s.order ?? [],
                                        filter: [],
                                        groupFilter: [],
                                        outputParameters: [],
                                        conditionalAppearance: [],
                                        totalsPlacement: s.totalsPlacement ?? "begin",
                                        rows: [{id: "r1", name: s.pivot.rowField, kind: "group" as const, groupFields: [s.pivot.rowField], detailMode: "aggregated" as const, selection: [s.pivot.rowField], order: [], filter: [], groupFilter: [], outputParameters: [], conditionalAppearance: []}],
                                        columns: [{id: "c1", name: s.pivot.colField, kind: "group" as const, groupFields: [s.pivot.colField], detailMode: "aggregated" as const, selection: [s.pivot.colField], order: [], filter: [], groupFilter: [], outputParameters: [], conditionalAppearance: []}],
                                    }]
                                    : (s.groupFields ?? []).length > 0
                                        ? [{
                                            id: "grp_1",
                                            name: s.groupFields![0],
                                            kind: "group" as const,
                                            groupFields: [...(s.groupFields ?? [])],
                                            detailMode: s.detailMode ?? "records",
                                            selection: s.selection ?? [],
                                            order: s.order ?? [],
                                            filter: [],
                                            groupFilter: [],
                                            outputParameters: [],
                                            conditionalAppearance: [],
                                            totalsPlacement: s.totalsPlacement ?? "begin",
                                        }]
                                        : [{
                                            id: "details_1",
                                            name: "Details",
                                            kind: "details" as const,
                                            groupFields: [],
                                            detailMode: s.detailMode ?? "records",
                                            selection: s.selection ?? [],
                                            order: s.order ?? [],
                                            filter: [],
                                            groupFilter: [],
                                            outputParameters: [],
                                            conditionalAppearance: [],
                                            totalsPlacement: s.totalsPlacement ?? "begin",
                                        }]
                            return {
                                name: v.name,
                                presentation: v.presentation ?? v.name,
                                selection: [...(s.selection ?? [])],
                                filter: [...(s.filter ?? []), ...(s.groupFilters ?? [])].map((fl: any) => ({
                                    groupField: fl.groupField,
                                    field: String(fl.field ?? ""),
                                    comparison: String(fl.op ?? fl.comparison ?? "eq"),
                                    value: fl.value,
                                    use: fl.use !== false,
                                })),
                                order: (s.order ?? []).map(o => ({
                                    field: o.field,
                                    direction: o.dir,
                                    use: true,
                                })),
                                outputParameters: [],
                                resources: (s.resources ?? []).map(rName => {
                                    const match = canonicalSchema.totalFields.find(t => (t.dataPath ?? t.name) === rName || t.name === rName)
                                    return {
                                        field: rName,
                                        expression: match?.expression ?? `Sum(${rName})`,
                                    }
                                }),
                                structure: struct as any,
                                conditionalAppearance: Array.isArray(s.appearance) ? structuredClone(s.appearance as any) : [],
                                groupFields: [...(s.groupFields ?? [])],
                                pivot: s.pivot ?? null,
                                detailMode: s.detailMode ?? "records",
                                includeDetails: s.includeDetails ?? (s.detailMode !== "aggregated"),
                                totalsPlacement: s.totalsPlacement ?? "begin",
                                templateBindings: s.templateBindings ? structuredClone(s.templateBindings) : undefined,
                                balanceConfig: s.balanceConfig ? balanceOverrides$(s.balanceConfig,canonicalSchema.totalFields) : undefined,
                                queryLanguage: s.queryLanguage,
                                queryText: s.queryText,
                            } as any
                        }),
                        fixedSettings: {
                            filter: (canonicalSchema.fixedSettings.filter ?? []).map((fl: any) => ({
                                field: String(fl.field ?? ""),
                                comparison: String(fl.op ?? fl.comparison ?? "eq"),
                                value: fl.value,
                                use: fl.use !== false,
                            })),
                            parameters: (canonicalSchema.fixedSettings.parameters ?? []).map((p: any) => typeof p === "string" ? p : String(p.name ?? "")),
                            order: (canonicalSchema.fixedSettings.order ?? []).map((o: any) => ({
                                field: String(o.field ?? ""),
                                direction: (o.dir ?? o.direction ?? "asc") as "asc" | "desc",
                                use: true,
                            })),
                            selection: [...(canonicalSchema.fixedSettings.selection ?? [])],
                            outputParameters: [],
                            conditionalAppearance: [],
                        },
                        templates: structuredClone(canonicalSchema.templates ?? []) as any,
                        fieldTemplates: structuredClone(canonicalSchema.fieldTemplates ?? []) as any,
                        groupTemplates: structuredClone(canonicalSchema.groupTemplates ?? []) as any,
                        groupHeaderTemplates: structuredClone(canonicalSchema.groupHeaderTemplates ?? []) as any,
                        totalFieldsTemplates: structuredClone(canonicalSchema.totalFieldsTemplates ?? []) as any,
                    }
                    const accepted = await openSkdReportDesigner$({
                        initialDto,
                        describeOptions: {
                            inheritedBindings: [...canonicalSchema.fieldTemplates, ...canonicalSchema.groupTemplates,
                                ...canonicalSchema.groupHeaderTemplates, ...canonicalSchema.totalFieldsTemplates],
                            templateCatalog: Object.fromEntries(Object.values(form$.parameters$.configuration.children)
                                .filter(owner => owner.prototype instanceof md_report)
                                .flatMap(owner => Object.values(owner.children ?? {}))
                                .filter(t => t.prototype instanceof md_template).map(t => {
                                    const source = (t as typeof md_template).source$() as {sections:Record<string,{rows:{cells:{parameter?:string}[]}[]}>}
                                    const sections = Object.fromEntries(Object.entries(source.sections).map(([name,section]) =>
                                        [name, [...new Set(section.rows.flatMap(row => row.cells.flatMap(cell => cell.parameter ? [cell.parameter] : [])))] ]))
                                    return [t.name, sections]
                                })),
                        },
                        isTreeDirty,
                        publishedPgVersion: pgVersion,
                        resolutionRoot$: form$.parameters$.configuration,
                        formParameters: {
                            owner$: form$,
                            view_mode$: ui_enum_form_view_mode.floating$,
                        },
                    })
                    if (accepted && typeof accepted === "object") {
                        currentRow.skd_schema_draft$ = applyReportDraft$(rawSchema, initialDto, accepted as SkdReportDraftDto$)
                        currentRow.skd_schema_dirty$ = true
                        markChangedUpward(currentRow)
                        onClassNameChange$()
                    }
                })()
            }}>Edit SKD Schema</button>
        </div>}
        {currentRow.posting_design$ && postingField$(currentRow.posting_design$.document$) && <PostingEditor$
            draft$={currentRow.posting_design$} types$={accountingHost$.available$}
            readOnly$={currentRow.marked_deleted$ || !form$.parameters$.source_authoring_allowed$ ||
                import.meta.env?.TYPESER_CONFIG_IN_NODE_MODULES === true}
            changed$={() => {
                markChangedUpward(currentRow)
                form$.items$.MetadataTree.refresh_request$ = String(form$.metadata_tree$.rVer)
                onClassNameChange$()
            }}
        />}
        {currentRow.accounting_design$ && <AccountingEditor$
            key={currentRow.id} draft$={currentRow.accounting_design$} host$={accountingHost$}
            readOnly$={currentRow.marked_deleted$ || !form$.parameters$.source_authoring_allowed$ ||
                import.meta.env?.TYPESER_CONFIG_IN_NODE_MODULES === true}
            onChange$={() => {
                markChangedUpward(currentRow)
                form$.items$.MetadataTree.refresh_request$ = String(form$.metadata_tree$.rVer)
                onClassNameChange$()
            }}
        />}
        {currentRow.exchange_content$ && <ExchangeContentEditor$
            key={currentRow.id}
            draft$={currentRow.exchange_content$}
            candidates$={[...form$.metadata_tree$.iterate(true)].flatMap(row$ =>
                !row$.marked_deleted$ && isMetadataClassToken(row$.md$) &&
                row$.md$.parent_$ === form$.parameters$.configuration ?
                    [{token$: row$.md$, id$: row$.id, new$: row$.is_new$}] : [])}
            readOnly$={currentRow.marked_deleted$ || !form$.parameters$.source_authoring_allowed$ ||
                import.meta.env?.TYPESER_CONFIG_IN_NODE_MODULES === true}
            readSource$={() => readExchangeSource$(form$.parameters$.configuration)}
            onChange$={() => {markChangedUpward(currentRow, true); onClassNameChange$()}}
        />}
        {fields}
        {dataPath$ instanceof md_site && <SiteNavigationPreviewPanel
            configuration$={form$.parameters$.configuration}
            site$={dataPath$}
            onSelectTarget$={target$ => {
                const row$ = findMetadataRow(form$.metadata_tree$, candidate$ => candidate$.md$ === target$)
                if (row$) onMetadataRowOpening$(row$)
            }}
        />}
    </>
}

function SourceLink(this: RuntimeItem<any>, {dataPath$, actions$, title$, showCopy$ = true}: SourceLinkProps) {
    const sourcePath = "" + dataPath$
    const sourceHref = sourcePath
        ? `jetbrains://idea/navigate/reference?${sourcePath}`
        : undefined

    return <span className={styles.sourceActions}>
        <DecorationJSX
            key={sourcePath}
            className={styles.sourceLink}
            link$={sourceHref}
            tooltip$={sourcePath}
            title$={title$ ?? "Open in IntelliJ IDEA"}
            onClick$={event => {
                if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
                event.preventDefault()
                if (!sourcePath) return
                void fetchPost(`dev/open-file?${sourcePath}&token=${encodeURIComponent(__DEV_TOKEN__)}`).then(result => {
                    if (!result.ok) console.error("Open in IntelliJ IDEA failed", result.er)
                })
            }}
        />
        {showCopy$ && <button
                className={styles.sourceCopyButton}
                type="button"
                disabled={!sourcePath}
                aria-label="Copy source path"
                title={sourcePath || "Copy source path"}
                onClick={() => {
                    void navigator.clipboard.writeText(sourcePath).catch(error => {
                        console.error("Copy source path failed", error)
                    })
                }}
            >
                <Icon icon={contentCopy}/>
            </button>}
        {actions$}
    </span>
}

function metadataTypeUsages(
    configuration$: Md_root,
    target$: Md_root,
    rows$: RuntimeAttrTree<dba_metadata_row>,
) {
    const types$ = [...Object.values(configuration$.children)]
    for (let index$ = 0; index$ < types$.length; index$++) {
        types$.push(...Object.values(types$[index$].children ?? {}))
    }
    // Preserve the first depth-first match, including attached types. Rebuild after edits.
    const ownerRows$ = new Map<Md_root, Row<dba_metadata_row>>()
    for (const row$ of rows$.iterate(true)) {
        const token$ = row$.md$
        if (isMetadataClassToken(token$) && !ownerRows$.has(token$)) ownerRows$.set(token$, row$)
    }
    const usages$: {owner$: Md_root, fieldName$: string, fieldRow$: Row<dba_metadata_row>}[] = []
    for (const owner$ of types$) {
        const ownerRow$ = ownerRows$.get(owner$)
        if (!ownerRow$) {
            const baseType$ = Object.getPrototypeOf(owner$)
            if (baseType$ === md_site || baseType$ === md_subsystem || baseType$ === md_command_group || baseType$ === md_document_numerator || owner$.prototype instanceof md_trigger || owner$.prototype instanceof md_api_service || owner$.prototype instanceof md_api_operation || owner$.prototype instanceof md_api_resource) continue
            throw new Error(`Missing configurator type row for ${owner$.name}`)
        }
        if (!ownerRow$.marked_deleted$ && ownerRow$.exchange_content$?.entries$.some(entry$ => entry$.type$ === target$))
            usages$.push({owner$, fieldName$: "Content", fieldRow$: ownerRow$})
        // Like fieldsAutoGroup, only declared fields have navigable rows on this owner.
        for (const field$ of Object.values(owner$.fields_$)) {
            const storedType$ = field$.value_type$
            const valueType$ = field$ instanceof attr_collection_list &&
                storedType$?.prototype instanceof value_list_item_any
                ? storedType$.fields_$.value$?.value_type$
                : storedType$
            if (valueType$ !== target$) continue
            const fieldRow$ = metadataFieldDefinitionRow(ownerRow$, field$.name$)
            if (!fieldRow$) {
                if (field$ instanceof attr_standard) continue
                throw new Error(`Missing configurator field row for ${owner$.name}.${field$.name$}`)
            }
            usages$.push({owner$, fieldName$: field$.name$, fieldRow$})
        }
    }
    return usages$.sort((left$, right$) => {
        const ownerOrder$ = (left$.owner$.name$ || left$.owner$.name)
            .localeCompare(right$.owner$.name$ || right$.owner$.name)
        return ownerOrder$ || left$.fieldName$.localeCompare(right$.fieldName$)
    })
}

function metadataFieldDefinitionRow(
    ownerRow$: Row<dba_metadata_row>,
    fieldName$: string,
) {
    for (const groupRow$ of ownerRow$.children) {
        if (groupRow$.md$ !== attr_field && groupRow$.md$ !== standard) continue
        for (const fieldRow$ of groupRow$.children) {
            if (fieldRow$.md$ instanceof attr_field && fieldRow$.md$.name$ === fieldName$) return fieldRow$
        }
    }
}

type MetadataAutoGroup = Md_root | {
    md: Md_root
    children(owner: Md_root): Iterable<MetadataData>
}

type MetadataStandardAttribute = {
    name$: keyof typeof standardAttributeIds
    optional: boolean
    defaultValueType$?: Md_root | null
    typeFilter$?: (type$: Md_root) => boolean
} & ({
    allowedTypeGroups: readonly Md_root[]
    fixedTypeGroups?: never
} | {
    allowedTypeGroups?: never
    fixedTypeGroups: Md_root
} | {
    allowedTypeGroups?: never
    fixedTypeGroups?: never
})

type MetadataStandardAttributeRule = MetadataStandardAttribute & {
    owners: readonly Md_root[]
}

const formFieldRoles: readonly Attr_field[] = [
    attr_unknown,
    attr_data_path,
    attr_dynamic_view,
    attr_scalar,
    attr_memory,
    attr_persistent,
    attr_ref,
    attr_type,
    attr_ref_union,
    attr_memory_union,
    attr_scalar_list,
    attr_scalar_ref_union,
    attr_table,
    attr_ref_list,
    attr_ref_union_list,
    attr_memory_union_list,
    attr_scalar_ref_union_list,
    attr_tree,
]

const memoryObjectFieldRoles: readonly Attr_field[] = [
    attr_data_path,
    attr_scalar,
    attr_memory,
    attr_ref,
    attr_ref_union,
    attr_scalar_list,
    attr_scalar_ref_union,
    attr_table,
    attr_ref_list,
    attr_ref_union_list,
    attr_scalar_ref_union_list,
    attr_tree,
]

const persistentFieldRoles: readonly Attr_field[] = [...memoryObjectFieldRoles, attr_standard]
const registerFieldRoles: readonly Attr_field[] = [...persistentFieldRoles, attr_register_resource]

const metadataFieldTypeGroups = new Map<Attr_field, readonly Md_root[] | null>([
    [attr_unknown, null],
    [attr_data_path, [md_object]],
    [attr_dynamic_view, null],
    [attr_scalar, [md_scalars]],
    [attr_scalar_list, [md_scalars]],
    [attr_memory, [md_memory_object, sys_enum]],
    [attr_table, [md_memory_object, md_independent_info_register]],
    [attr_tree, [md_memory_object]],
    [attr_persistent, [md_persistent]],
    [attr_ref, [md_persistent]],
    [attr_ref_list, [md_persistent]],
    [attr_type, [md_union, md_persistent]],
    [attr_type_list, [md_root]],
    [attr_ref_union, [md_ref_union]],
    [attr_ref_union_list, [md_ref_union]],
    [attr_scalar_ref_union, [md_scalar_ref_union]],
    [attr_scalar_ref_union_list, [md_scalar_ref_union]],
    [attr_memory_union, [md_memory_union]],
    [attr_memory_union_list, [md_memory_union]],
    [attr_register_resource, [md_number]],
])

const standardAttributeRules: readonly MetadataStandardAttributeRule[] = [
    {name$: "ref$", owners: [md_catalog, md_document, md_characteristic_type_plan, md_chart_of_accounts, md_exchange_plan, md_enum], optional: false},
    {name$: "description$", owners: [md_catalog, md_characteristic_type_plan, md_chart_of_accounts, md_exchange_plan], allowedTypeGroups: [md_string], typeFilter$: type$ => type$ !== sys_uuid, optional: false},
    {name$: "description$", owners: [md_enum], fixedTypeGroups: sys_string100, optional: false},
    {name$: "code$", owners: [md_catalog, md_characteristic_type_plan], allowedTypeGroups: [md_number, md_string], defaultValueType$: sys_integer, typeFilter$: numberingCodeType$, optional: true},
    {name$: "code$", owners: [md_exchange_plan], allowedTypeGroups: [md_string], defaultValueType$: sys_string100, typeFilter$: type$ => type$ !== sys_uuid, optional: false},
    {name$: "is_deleted$", owners: [md_exchange_plan], fixedTypeGroups: sys_bool, optional: false},
    {name$: "sent_no$", owners: [md_exchange_plan], fixedTypeGroups: sys_exchange_number, optional: false},
    {name$: "received_no$", owners: [md_exchange_plan], fixedTypeGroups: sys_exchange_number, optional: false},
    {name$: "exchange_date$", owners: [md_exchange_plan], fixedTypeGroups: sys_timestamp, optional: false},
    {name$: "code$", owners: [md_chart_of_accounts], allowedTypeGroups: [md_string], typeFilter$: type$ => type$ !== sys_uuid, optional: false},
    {name$: "code$", owners: [md_document], allowedTypeGroups: [md_number, md_string], defaultValueType$: sys_integer, typeFilter$: numberingCodeType$, optional: false},
    {name$: "date$", owners: [md_document], fixedTypeGroups: sys_data_time, optional: false},
    {name$: "type$", owners: [md_characteristic_type_plan], allowedTypeGroups: [md_scalar_ref_union], defaultValueType$: null, typeFilter$: type$ => type$.prototype instanceof md_scalar_ref_union, optional: true},
    {name$: "parent$", owners: [md_catalog, md_characteristic_type_plan, md_chart_of_accounts], optional: true},
    {name$: "is_group$", owners: [md_catalog, md_characteristic_type_plan], fixedTypeGroups: sys_bool, optional: true},
    {name$: "owner$", owners: [md_catalog, md_characteristic_type_plan], allowedTypeGroups: [md_persistent, md_ref_union], defaultValueType$: null, optional: true},
    {name$: "order$", owners: [md_chart_of_accounts], allowedTypeGroups: [md_string], typeFilter$: type$ => type$ !== sys_uuid, optional: true},
    {name$: "account_type$", owners: [md_chart_of_accounts], fixedTypeGroups: sys_account_type, optional: false},
    {name$: "off_balance$", owners: [md_chart_of_accounts], fixedTypeGroups: sys_bool, optional: false},
    {name$: "is_deleted$", owners: [md_catalog, md_document, md_characteristic_type_plan, md_chart_of_accounts], allowedTypeGroups: [md_boolean], defaultValueType$: sys_bool, optional: true},
    {name$: "posted$", owners: [md_document], allowedTypeGroups: [md_boolean], defaultValueType$: sys_bool, optional: true},
    {name$: "is_debit$", owners: [md_accumulation_register], allowedTypeGroups: [md_boolean], defaultValueType$: sys_bool, optional: false},
    {name$: "active$", owners: [md_info_register, md_accumulation_register, md_turnover_register, md_accounting_register], fixedTypeGroups: sys_bool, optional: false},
    {name$: "rn$", owners: [md_info_register, md_accumulation_register, md_turnover_register, md_accounting_register], fixedTypeGroups: sys_integer, optional: false},
    {name$: "period$", owners: [md_info_register, md_independent_info_register], allowedTypeGroups: [md_temporal], optional: true},
    {name$: "period$", owners: [md_accumulation_register, md_turnover_register, md_accounting_register], fixedTypeGroups: sys_timestamp, optional: true},
    {name$: "period_adjustment$", owners: [md_accounting_register], fixedTypeGroups: sys_integer, optional: true},
    {name$: "account_dr$", owners: [md_accounting_register], allowedTypeGroups: [md_chart_of_accounts], optional: true},
    {name$: "account_cr$", owners: [md_accounting_register], allowedTypeGroups: [md_chart_of_accounts], optional: true},
    {name$: "account$", owners: [md_accounting_register], allowedTypeGroups: [md_chart_of_accounts], optional: true},
    {name$: "record_type$", owners: [md_accounting_register], fixedTypeGroups: sys_accounting_record_type, optional: true},
    {name$: "recorder$", owners: [md_info_register, md_accumulation_register, md_turnover_register, md_accounting_register], allowedTypeGroups: [md_document, md_ref_union], typeFilter$: isValidRecorderType$, optional: false},
]
function reservedStandardAttributeName(owner: Md_root, name: string, existing?: attr_field) {
    if (name === "posted$" && existing && owner.fields_$.posted$ === existing && !(existing instanceof attr_standard) && existing.code$ > 0)
        return false
    return !!standardAttributeRule(owner, name) ||
        (owner === md_persistent || owner.prototype instanceof md_persistent) && name === "version$" ||
        name === "parent_id$"
}

function standardAttributesFor(owner: Md_root): readonly MetadataStandardAttribute[] {
    return standardAttributeRules.filter(rule => rule.owners.includes(owner))
}

function standardAttributeRule(owner: Md_root, name: string) {
    const baseType = Object.getPrototypeOf(owner) as Md_root
    const standardName = name === "is_logged$" && owner.fields_$?.is_logged$ instanceof attr_standard ? "posted$" : name
    return standardAttributeRules.find(rule => rule.owners.includes(baseType) && rule.name$ === standardName)
}

function standardAttributeRuleForMetadataRow(row: Row<dba_metadata_row>) {
    const field = row.md$
    const owner = row.parentRow?.parentRow?.md$
    if (!(field instanceof attr_field) || row.parentRow?.md$ !== standard || !owner || !isMetadataClassToken(owner)) return
    return standardAttributeRule(owner, field.name$)
}

function fieldTypeGroupsForMetadataRow(row: Row<dba_metadata_row>) {
    const field = row.md$
    if (!(field instanceof attr_field) || row.parentRow?.md$ !== attr_field) return
    const role = field.metadata_$ as Attr_field
    if (!metadataFieldTypeGroups.has(role)) {
        throw new Error(`Missing configurator value type mapping for ${role.name}`)
    }
    return metadataFieldTypeGroups.get(role)
}

type ConfiguratorClassStore = {
    conf_owner_$?: Md_root
}

function configuratorClassStore(md: Md_root) {
    return (md as Md_root & { readonly [STORE_PATH]: ConfiguratorClassStore })[STORE_PATH]
}

function configuratorClassOwner(md: Md_root) {
    return configuratorClassStore(md).conf_owner_$
}

function setConfiguratorClassOwner(md: Md_root, owner: Md_root) {
    const rootOwner = configuratorClassOwner(owner) ?? owner
    const storage = configuratorClassStore(md)
    if (storage.conf_owner_$ && storage.conf_owner_$ !== rootOwner) {
        throw new Error(`Configurator owner mismatch for ${md.name}`)
    }
    storage.conf_owner_$ = rootOwner
}

function metadataFieldOwner(row: Row<dba_metadata_row>) {
    if (!(row.md$ instanceof attr_field) ||
        row.parentRow?.md$ !== attr_field && row.parentRow?.md$ !== standard) return
    const owner = row.parentRow.parentRow?.md$
    return owner && isMetadataClassToken(owner) ? owner : undefined
}

function metadataTypeChoiceList(
    configuration: Md_root,
    allowedTypeGroups: readonly Md_root[],
    fieldOwner: Md_root,
    typeFilter?: (type: Md_root) => boolean,
) {
    const types = new Set<Md_root>()
    const fieldRootOwner = configuratorClassOwner(fieldOwner) ?? fieldOwner
    const restrictMemoryObjects = allowedTypeGroups.some(group =>
        group === md_memory_object || group.prototype instanceof md_memory_object)
    const candidateTypes: Md_root[] = []
    const visitedTypes = new Set<Md_root>()
    for (const root of [md_root, configuration]) {
        const descendants = [...Object.values(root.children)]
        for (let index = 0; index < descendants.length; index++) {
            const type = descendants[index]
            if (visitedTypes.has(type)) continue
            visitedTypes.add(type)
            candidateTypes.push(type)
            descendants.push(...Object.values(type.children ?? {}))
        }
    }
    for (const type of candidateTypes) {
        if (typeFilter && !typeFilter(type)) continue
        if (allowedTypeGroups.includes(type) && type !== md_boolean) continue
        if (!allowedTypeGroups.some(group => type === group || type.prototype instanceof group)) continue
        const typeOwner = restrictMemoryObjects && (type === md_memory_object || type.prototype instanceof md_memory_object)
            ? configuratorClassOwner(type)
            : undefined
        if (typeOwner && typeOwner !== fieldRootOwner) continue
        types.add(type)
    }
    return new RuntimeAttrTable<value_list_item_any>(
        [...types]
            .map(value$ => ({presentation$: String(value$), value$}))
            .sort((left, right) => {
                const ownerOrder = Number(!configuratorClassOwner(left.value$)) -
                    Number(!configuratorClassOwner(right.value$))
                return ownerOrder || left.presentation$.localeCompare(right.presentation$)
            }),
    )
}

function allowsSharedRegisterValue$(owner$: Md_root, field$: attr_field) {
    return field$.info_register_kind$ === sys_info_register_field_kind.attribute$ ||
        !(owner$.prototype instanceof md_info_register || owner$.prototype instanceof md_independent_info_register ||
          owner$.prototype instanceof md_accumulation_register || owner$.prototype instanceof md_turnover_register || owner$.prototype instanceof md_accounting_register)
}

export function showRequiredSetting$(field$: attr_field, owner$: MetadataData | undefined) {
    // Keep Auto reachable until the user resolves a conflicting override.
    return !!owner$ && isMetadataClassToken(owner$) && (field$.required$ === true || supportsRequiredField$(field$, owner$))
}

export function metadataFieldSaveError$(
    configuration$: Md_root,
    row$: MetadataSaveRow,
    owner$: Md_root,
) {
    if (!(row$.md$ instanceof attr_field)) return
    const field$ = row$.md$
    if (field$.required$ && !supportsRequiredField$(field$, owner$)) return "Required needs a user-entered value or collection"
    if (isSharedScalar$(field$.value_type$) && !allowsSharedRegisterValue$(owner$, field$))
        return "Shared scalar register fields must be attributes"
    if (owner$.prototype instanceof md_independent_info_register) {
        const error$ = independentInfoRegisterFieldError$(field$)
        if (error$) return error$
    }
    const formOwner$ = owner$ === md_form || owner$.prototype instanceof md_form
    if (field$.stored_data$ && !formOwner$) return "stored_data$ is allowed only for forms"
    if (field$.metadata_$ === attr_dynamic_view) {
        if (!formOwner$) return "Dynamic View Attribute is allowed only for forms"
        if (!(field$.value_type$ instanceof md_dynamic_view)) return "Dynamic View Attribute must contain md_dynamic_view"
        return
    }
    if (!formOwner$ && (field$ instanceof attr_memory_union || field$ instanceof attr_memory_union_list)) {
        return `${field$.metadata_$.description$ || field$.metadata_$.name} is allowed only for forms`
    }
    if (row$.parentRow?.md$ === standard && !(field$ instanceof attr_standard)) {
        return `Standard attribute ${field$.name$} must use attr_standard`
    }
    if (row$.parentRow?.md$ === attr_field && reservedStandardAttributeName(owner$, field$.name$, field$)) {
        return `name$ ${field$.name$} is reserved for a standard attribute`
    }
    const storedType$ = field$.value_type$
    const type$ = field$ instanceof attr_collection_list &&
    storedType$?.prototype instanceof value_list_item_any
        ? storedType$.fields_$.value$?.value_type$ ?? storedType$
        : storedType$
    // md_root is the open family for both a single class token and its list.
    // It is the root itself, so the descendant picker never contains it.
    if ((field$ instanceof attr_type_list || field$ instanceof attr_type) && type$ === md_root) return
    const metadataRow$ = row$ as Row<dba_metadata_row>
    const standardRule$ = standardAttributeRuleForMetadataRow(metadataRow$)
    if (standardRule$?.fixedTypeGroups) {
        if (type$ !== standardRule$.fixedTypeGroups) {
            return `value_type$ must be ${standardRule$.fixedTypeGroups.name}`
        }
        return
    }
    if (standardRule$ && !standardRule$.allowedTypeGroups) {
        if (type$ !== owner$) return `value_type$ must be ${owner$.name}`
        return
    }
    const allowedTypeGroups$ = standardRule$?.allowedTypeGroups ??
        fieldTypeGroupsForMetadataRow(metadataRow$)
    if (allowedTypeGroups$ === undefined) return
    if (allowedTypeGroups$ === null) {
        if (type$ !== null) return "value_type$ must be null"
        return
    }
    const choices$ = metadataTypeChoiceList(configuration$, allowedTypeGroups$, owner$, standardRule$?.typeFilter$)
    if (![...choices$].some(choice$ => choice$.value$ === type$)) {
        return `value_type$ ${type$?.name ?? "null"} is not available for this field`
    }
}

function isPredefinedValue(value: MetadataData): value is md_catalog | md_enum | md_characteristic_type_plan | md_chart_of_accounts | md_settings | md_site | md_subsystem | md_command_group | md_document_numerator | md_trigger | md_api_service | md_api_operation | md_api_resource {
    return value instanceof md_catalog || value instanceof md_enum || value instanceof md_characteristic_type_plan || value instanceof md_chart_of_accounts || value instanceof md_settings || value instanceof md_command_group || value instanceof md_document_numerator || value instanceof md_site || value instanceof md_subsystem || value instanceof md_trigger || value instanceof md_api_service || value instanceof md_api_operation || value instanceof md_api_resource
}

function predefinedValueText(value: md_catalog | md_enum | md_characteristic_type_plan | md_chart_of_accounts | md_settings | md_site | md_subsystem | md_command_group | md_document_numerator | md_trigger | md_api_service | md_api_operation | md_api_resource) {
    if (value instanceof md_command_group || value instanceof md_document_numerator) return displayMetadataName(value.predefined_name$)
    if (value instanceof md_api_service || value instanceof md_api_operation || value instanceof md_api_resource)
        return `${displayMetadataName(value.predefined_name$)} (${value.description$})`
    if (value instanceof md_site || value instanceof md_subsystem) return String(value)
    if (value instanceof md_settings) return String(value)
    if (value instanceof md_trigger) {
        const separator$ = value.predefined_name$.lastIndexOf("$", value.predefined_name$.length - 2)
        return `${displayMetadataName(value.predefined_name$.slice(separator$ + 1))} (${String(value.trigger_type$)})`
    }
    return `${displayMetadataName(value.predefined_name$)} (${String(value)})`
}

function displayMetadataName(name: string) {
    return name.endsWith("$") ? name.slice(0, -1) : `???${name}`
}

type MetadataGroup = {
    md: Md_root
    fieldRoles?: readonly Attr_field[]
    standardAttributes?: readonly MetadataStandardAttribute[]
} & ({
    children: readonly MetadataGroup[]
    childAutoGroups?: never
    attachedChildAutoGroups?: never
} | {
    children?: never
    childAutoGroups: readonly MetadataAutoGroup[]
    attachedChildAutoGroups?: readonly MetadataAutoGroup[]
})

function collectMetadataGroupTokens(
    group: MetadataGroup,
    metadataGroupTokens: Set<Md_root>,
    terminalBaseTypes: Set<Md_root>,
    generatedAutoGroupTokens: Set<Md_root>,
) {
    metadataGroupTokens.add(group.md)
    if (!group.children) {
        terminalBaseTypes.add(group.md)
        if (group.standardAttributes?.length) generatedAutoGroupTokens.add(standard)
        for (const autoGroup of group.childAutoGroups) {
            if (typeof autoGroup !== "function") generatedAutoGroupTokens.add(autoGroup.md)
        }
        return
    }
    for (const child of group.children) {
        collectMetadataGroupTokens(child, metadataGroupTokens, terminalBaseTypes, generatedAutoGroupTokens)
    }
}

function metadataRowCaption$(md: MetadataData, metadataGroupTokens: ReadonlySet<Md_root>) {
    return !isMetadataClassToken(md) && typeof (md as sys_ui_form_command).title$ === "string"
        ? (md as sys_ui_form_command).title$
        : isMetadataClassToken(md)
            ? md === standard ? "Standard Fields" : md === commands ? "Commands" : metadataGroupTokens.has(md) ? (md === md_chart_of_accounts ? "Charts of Accounts" : `${String(md)}s`) : md.name$ || md.name
            : md instanceof attr_field ? `${displayMetadataName(md.name$)}: ${String(md.value_type$)}`
                : isPredefinedValue(md) ? predefinedValueText(md) : String(md)
}

function MetadataCell(use$: <T extends any[]>(...p: T) => T, row$: Row<dba_metadata_row>, metadataGroupTokens: ReadonlySet<Md_root>) {
    const mdPath = row$.md$;
    const [md] = use$(mdPath);
    use$((mdPath as any).name$, (mdPath as any).value_type$, (mdPath as any).predefined_name$)
    const classToken = isMetadataClassToken(md) ? md : md.metadata_$
    const picture$ = md instanceof md_subsystem ? use$((mdPath as md_subsystem).picture$)[0] : undefined
    const icon = (picture$ && subsystemPicture$(picture$)) || classToken.icon$ || (Object.getPrototypeOf(classToken) as Md_root).icon$ || questionIcon
    return <span className={styles.metadataCell}>
        <Icon icon={icon as typeof folderIcon}/>
        {metadataRowCaption$(md, metadataGroupTokens)}
    </span>
}

type AttachedMetadataTypes = ReadonlyMap<Md_root, readonly Md_root[]>

function fillMetadataTree(
    form: Pick<dba_root_layout, "metadata_tree$">,
    configuration: Md_root,
    metadataGroups: readonly MetadataGroup[],
    addedStandardFields$?: {readonly ownerName$: string, readonly fieldName$: string, readonly typeName$: string}[],
) {
    const tree = form.metadata_tree$
    tree.clear()

    const root = addMetadataRow(tree, configuration)
    const entries = Object.entries(configuration.children)
    const typesByName = new Map(entries.map(([, md]) => [md.name, md]))
    const applicationTypes: Md_root[] = []
    const attachedTypesByOwner = new Map<Md_root, Md_root[]>()
    const registeredAttachedTypes = new Set<Md_root>()
    const registerAttachedType = (owner: Md_root, md: Md_root) => {
        if (registeredAttachedTypes.has(md)) return
        const sourceName = md.name
        const separator = sourceName.indexOf("$")
        const command$ = Object.getPrototypeOf(md) === md_command
        const qualified$ = separator > 0 && sourceName.slice(0, separator) === owner.name
        if (!qualified$ && !command$) {
            throw new Error(`Invalid attached metadata class name: ${sourceName}`)
        }
        const baseType = Object.getPrototypeOf(md)
        if (baseType !== md_form && baseType !== md_memory_object && baseType !== md_template && !command$) {
            throw new Error(`Invalid attached metadata class type: ${sourceName}`)
        }
        if (qualified$) {
            setConfiguratorClassOwner(md, owner)
            ;(md as { name$: string }).name$ = sourceName.slice(separator + 1)
        }
        const attachedTypes = attachedTypesByOwner.get(owner) ?? []
        attachedTypes.push(md)
        attachedTypesByOwner.set(owner, attachedTypes)
        registeredAttachedTypes.add(md)
    }
    for (const [, md] of entries) {
        if (md.folder_$ === "sys" || md.folder_$?.startsWith("sys/")) {
            applicationTypes.push(md)
            continue
        }
        const sourceName = md.name
        const separator = sourceName.indexOf("$")
        const baseType = Object.getPrototypeOf(md)
        const owner = separator > 0 &&
            (baseType === md_form || baseType === md_memory_object || baseType === md_template)
            ? typesByName.get(sourceName.slice(0, separator))
            : undefined
        if (!owner) {
            applicationTypes.push(md)
            continue
        }
        registerAttachedType(owner, md)
    }
    const registerNestedAttachedTypes = (owner: Md_root) => {
        for (const child of Object.values(owner.children ?? {})) {
            const baseType = Object.getPrototypeOf(child)
            if (baseType !== md_form && baseType !== md_memory_object && baseType !== md_command && baseType !== md_template) continue
            registerAttachedType(owner, child)
            registerNestedAttachedTypes(child)
        }
    }
    for (const owner of applicationTypes) registerNestedAttachedTypes(owner)
    for (const group of metadataGroups) {
        fillMetadataGroup(root.children, group, applicationTypes, attachedTypesByOwner, metadataGroups, addedStandardFields$)
    }
    return attachedTypesByOwner
}

type MetadataRows = Iterable<Row<dba_metadata_row>> & { addLast(): Row<dba_metadata_row> }

function fillMetadataGroup(
    rows: MetadataRows,
    group: MetadataGroup,
    applicationTypes: Md_root[],
    attachedTypesByOwner: AttachedMetadataTypes,
    metadataGroups: readonly MetadataGroup[],
    addedStandardFields$?: {readonly ownerName$: string, readonly fieldName$: string, readonly typeName$: string}[],
) {
    const row = addMetadataRow(rows, group.md)
    if (group.md === md_site || group.md === md_command_group || group.md === md_document_numerator) {
        for (const owner of applicationTypes) {
            if (Object.getPrototypeOf(owner) !== group.md) continue
            for (const value$ of Object.values(owner.values_$)) {
                if (!(value$ instanceof group.md) || value$.metadata_$ !== owner) {
                    throw new Error(`Invalid ${group.md.name} member: ${owner.name}`)
                }
                addMetadataRow(row.children, value$)
            }
        }
        return
    }
    if (group.md === md_subsystem) {
        for (const owner of applicationTypes) {
            if (Object.getPrototypeOf(owner) !== md_subsystem) continue
            const ownerValues = Object.values(owner.values_$) as md_subsystem[]
            const ownerValueSet = new Set(ownerValues)
            const addedValues = new Set<md_subsystem>()
            const storedParent$ = (value$: md_subsystem) => {
                const parent$ = (value$ as any)[STORE_PATH].parent$ as md_subsystem | undefined
                return parent$ === parent$?.metadata_$.empty_value_$ ? undefined : parent$
            }
            const appendChildren = (parent$: md_subsystem | undefined, targetRows: MetadataRows) => {
                for (const value$ of ownerValues) {
                    if (storedParent$(value$) !== parent$) continue
                    if (addedValues.has(value$)) throw new Error(`Cyclic subsystem hierarchy: ${owner.name}`)
                    addedValues.add(value$)
                    const valueRow$ = addMetadataRow(targetRows, value$)
                    appendChildren(value$, valueRow$.children)
                }
            }
            for (const value$ of ownerValues) {
                const parent$ = storedParent$(value$)
                if (parent$ && !ownerValueSet.has(parent$)) {
                    throw new Error(`Subsystem parent belongs to another class: ${owner.name}`)
                }
            }
            appendChildren(undefined, row.children)
            if (addedValues.size !== ownerValues.length) throw new Error(`Cyclic subsystem hierarchy: ${owner.name}`)
        }
        return
    }
    if (group.md === md_api_service) {
        const members$ = applicationTypes.flatMap(owner$ => Object.values(owner$.values_$))
        for (const service$ of members$) {
            if (!(service$ instanceof md_api_service)) continue
            const serviceRow$ = addMetadataRow(row.children, service$)
            for (const base$ of [md_api_operation, md_api_resource]) {
                const memberGroup$ = addMetadataRow(serviceRow$.children, base$)
                for (const member$ of members$) if (member$ instanceof base$ && member$.service$ === service$)
                    addMetadataRow(memberGroup$.children, member$)
            }
        }
        return
    }
    if (group.md === md_trigger) {
        for (const owner of applicationTypes) {
            if (!(owner.prototype instanceof md_trigger)) continue
            for (const value$ of Object.values(owner.values_$)) {
                if (!(value$ instanceof md_trigger) || value$.metadata_$ !== owner) {
                    throw new Error(`Invalid trigger value: ${owner.name}`)
                }
                const sourceName$ = value$.predefined_name$.endsWith("$") ? value$.predefined_name$.slice(0, -1) : value$.predefined_name$
                if (!sourceName$.includes("$")) addMetadataRow(row.children, value$)
            }
        }
        return
    }
    if (group.children) {
        for (const child of group.children) {
            fillMetadataGroup(row.children, child, applicationTypes, attachedTypesByOwner, metadataGroups, addedStandardFields$)
        }
        return
    }

    for (const md of applicationTypes) {
        if (Object.getPrototypeOf(md) !== group.md) continue
        addMetadataElement(
            metadataFolderRows(row.children, md.folder_$),
            md,
            group.childAutoGroups,
            md.parent_$ !== md_root
                ? group.standardAttributes
                : md === md_dynamic_view
                    ? group.standardAttributes
                    : undefined,
            attachedTypesByOwner,
            metadataGroups,
            false,
            addedStandardFields$,
        )
    }
}

function metadataFolderRows(rows: MetadataRows, path: string | undefined): MetadataRows {
    if (!path) return rows
    for (const name of path.split("/")) {
        if (!name) throw new Error(`Invalid metadata folder path: ${path}`)
        let folderRow: Row<dba_metadata_row> | undefined
        for (const row of rows) {
            if (!isMetadataClassToken(row.md$) && row.md$ instanceof folder && row.md$.name$ === name) {
                folderRow = row
                break
            }
        }
        folderRow ??= addMetadataRow(rows, folder.adjust_value$({name$: name}) as folder)
        rows = folderRow.children
    }
    return rows
}

function addMetadataRow(rows: { addLast(): Row<dba_metadata_row> }, md: MetadataData, isNew = false) {
    const row = rows.addLast()
    row.md$ = md
    if (md instanceof md_trigger) {
        const sourceName$ = md.predefined_name$.endsWith("$") ? md.predefined_name$.slice(0, -1) : md.predefined_name$
        row.local_predefined_name$ = `${sourceName$.slice(sourceName$.lastIndexOf("$") + 1)}$`
    }
    if (isMetadataClassToken(md) && md.prototype instanceof md_document)
        row.posting_design$ = new PostingDraft$(md as typeof md_document)
    if (isMetadataClassToken(md) && (isChartOfAccounts$(md) || isAccountingRegister$(md)))
        row.accounting_design$ = new AccountingDesign$(md)
    if (isMetadataClassToken(md) && md.prototype instanceof md_exchange_plan)
        row.exchange_content$ = new ExchangeContentDraft$(md as typeof md_exchange_plan, isNew)
    if (isMetadataClassToken(md) && (md === md_union || md.prototype instanceof md_union)) {
        const typeListRow$ = dba_metadata_row.fields_$.types$.value_type$
        if (!typeListRow$) throw new Error("DBA union type-list row is not materialized")
        row.types$ = new RuntimeAttrList<Md_root, Md_root>(
            [...(md as typeof md_union).types_$],
            json$ => typeListRow$.adjust_value$(json$),
        )
    }
    if (isNew) row.is_new$ = true
    return row
}

function addMetadataElement(
    rows: MetadataRows,
    md: Md_root,
    childAutoGroups: readonly MetadataAutoGroup[],
    standardAttributes: readonly MetadataStandardAttribute[] | undefined,
    attachedTypesByOwner: AttachedMetadataTypes,
    metadataGroups: readonly MetadataGroup[],
    isNew = false,
    addedStandardFields$?: {readonly ownerName$: string, readonly fieldName$: string, readonly typeName$: string}[],
) {
    const row = addMetadataRow(rows, md, isNew)
    const autoGroupRows = new Map<Md_root, Row<dba_metadata_row>>()
    let standardGroupRow: Row<dba_metadata_row> | undefined
    let standardGroupAdded = false
    for (const childAutoGroup of childAutoGroups) {
        const autoGroupToken = typeof childAutoGroup === "function" ? childAutoGroup : childAutoGroup.md
        if (autoGroupToken === attr_field && standardAttributes?.length) {
            standardGroupRow = addStandardAttributes(row, md, standardAttributes, addedStandardFields$)
            standardGroupAdded = true
        }
        const autoGroupRow = addMetadataRow(row.children, autoGroupToken)
        autoGroupRows.set(autoGroupToken, autoGroupRow)
        if (typeof childAutoGroup !== "function") {
            for (const child of childAutoGroup.children(md)) addMetadataRow(autoGroupRow.children, child)
        }
    }
    if (standardAttributes?.length && !standardGroupAdded) {
        throw new Error(`Missing Fields auto group for standard attributes of ${md.name}`)
    }
    if (standardGroupRow) {
        const fieldsGroupRow = autoGroupRows.get(attr_field)
        if (!fieldsGroupRow) throw new Error(`Missing Fields auto group for standard attributes of ${md.name}`)
        const orderedFields = [...standardGroupRow.children, ...fieldsGroupRow.children]
            .map(fieldRow => fieldRow.md$)
            .filter((field): field is attr_field =>
                field instanceof attr_field &&
                (md.fields_$ as Record<string, attr_field>)[field.name$] === field)
        if (md.parent_$ !== md_root) syncConfiguratorInstanceFields(md, orderedFields)
    }
    for (const attachedType of attachedTypesByOwner.get(md) ?? []) {
        const baseType = Object.getPrototypeOf(attachedType) as Md_root
        const baseGroup = findMetadataGroup(metadataGroups, baseType)
        if (!baseGroup || baseGroup.children) {
            throw new Error(`Missing terminal metadata group for attached ${attachedType.name}`)
        }
        const autoGroupRow = autoGroupRows.get(baseType)
        if (!autoGroupRow) throw new Error(`Missing ${baseType.name} auto group for ${md.name}`)
        addMetadataElement(
            autoGroupRow.children,
            attachedType,
            baseGroup.attachedChildAutoGroups ?? baseGroup.childAutoGroups,
            baseGroup.standardAttributes,
            attachedTypesByOwner,
            metadataGroups,
            false,
            addedStandardFields$,
        )
    }
    return row
}

function standardAttributeValueType(owner: Md_root, rule: MetadataStandardAttribute): Md_root | null {
    if (rule.defaultValueType$ !== undefined) return rule.defaultValueType$
    if (rule.fixedTypeGroups) return rule.fixedTypeGroups
    if (rule.allowedTypeGroups) return rule.allowedTypeGroups[0] ?? null
    return owner
}

function metadataDescription(name: string) {
    const text = (name.endsWith("$") ? name.slice(0, -1) : name)
        .replaceAll("_", " ")
        .replaceAll("$", " ")
    return text.charAt(0).toUpperCase() + text.slice(1)
}

function addStandardAttributes(
    ownerRow: Row<dba_metadata_row>,
    owner: Md_root,
    rules: readonly MetadataStandardAttribute[],
    addedStandardFields$?: {readonly ownerName$: string, readonly fieldName$: string, readonly typeName$: string}[],
) {
    const groupRow = addMetadataRow(ownerRow.children, standard)
    const fields = owner.fields_$ as Record<string, attr_field>
    // Preserve the physical spelling of earlier -10 fields and the positive code of
    // application-owned posted$ fields through DBA edits and Save to TS / Save Sites.
    const applicableRules = rules.flatMap(rule => {
        if (rule.name$ !== "posted$") return [rule]
        if (fields.is_logged$ instanceof attr_standard) return [{...rule, name$: "is_logged$" as const}]
        return fields.posted$ && !(fields.posted$ instanceof attr_standard) ? [] : [rule]
    })
    const expectedNames = new Set<string>(applicableRules.map(rule => rule.name$))
    const unexpected = Object.values(fields).find(field =>
        field instanceof attr_standard && !expectedNames.has(field.name$),
    )
    if (unexpected) throw new Error(`Unexpected standard attribute ${owner.name}.${unexpected.name$}`)

    for (const rule of applicableRules) {
        const existing = Object.hasOwn(fields, rule.name$) ? fields[rule.name$] : undefined
        const field = existing ?? attr_standard.adjust_value$({
            name$: rule.name$,
            value_type$: ownerRow.is_new$ && rule.name$ === "description$" ? sys_string100 : standardAttributeValueType(owner, rule),
            description$: metadataDescription(rule.name$),
        }) as attr_standard
        if (!rule.allowedTypeGroups && !rule.fixedTypeGroups) {
            ;(field as any)[STORE_PATH].value_type$ = owner
        }
        if (!existing && !rule.optional) {
            projectConfiguratorInstanceField(owner, field)
            markChangedUpward(ownerRow)
            addedStandardFields$?.push({
                ownerName$: owner.name$ || owner.name,
                fieldName$: rule.name$,
                typeName$: field.value_type$?.name$ || field.value_type$?.name || "null",
            })
        }
        const fieldRow = addMetadataRow(groupRow.children, field)
        if (!existing && rule.optional) fieldRow.marked_deleted$ = true
    }
    return groupRow
}

function findMetadataGroup(groups: readonly MetadataGroup[], md: Md_root): MetadataGroup | undefined {
    for (const group of groups) {
        if (group.md === md) return group
        const found = group.children && findMetadataGroup(group.children, md)
        if (found) return found
    }
}

type MetadataRowPolicy = {
    baseRow?: Row<dba_metadata_row>
    containerRow?: Row<dba_metadata_row>
    editable: boolean
    movable: boolean
}

function metadataRowPolicy(
    sourceRow: Row<dba_metadata_row> | undefined,
    terminalBaseTypes: ReadonlySet<Md_root>,
    generatedAutoGroupTokens: ReadonlySet<Md_root>,
): MetadataRowPolicy {
    if (!sourceRow) return {editable: false, movable: false}
    if (sourceRow.md$ === md_site) {
        return {baseRow: sourceRow, containerRow: sourceRow, editable: false, movable: false}
    }
    if (sourceRow.md$ instanceof md_site) {
        let baseRow = sourceRow.parentRow
        while (baseRow && baseRow.md$ !== md_site) baseRow = baseRow.parentRow
        if (!baseRow) throw new Error(`Missing site base row`)
        return {
            baseRow,
            containerRow: sourceRow.parentRow ?? baseRow,
            editable: true,
            movable: true,
        }
    }
    if (sourceRow.md$ === md_subsystem) {
        return {baseRow: sourceRow, containerRow: sourceRow, editable: false, movable: false}
    }
    if (sourceRow.md$ instanceof md_subsystem) {
        let baseRow = sourceRow.parentRow
        while (baseRow && baseRow.md$ !== md_subsystem) baseRow = baseRow.parentRow
        if (!baseRow) throw new Error(`Missing subsystem base row`)
        return {
            baseRow,
            containerRow: sourceRow.parentRow ?? baseRow,
            editable: true,
            movable: true,
        }
    }
    if (sourceRow.md$ === md_document_numerator || sourceRow.md$ === md_command_group || sourceRow.md$ === md_api_service || sourceRow.md$ === md_api_operation || sourceRow.md$ === md_api_resource)
        return {baseRow: sourceRow, containerRow: sourceRow, editable: false, movable: false}
    if (sourceRow.md$ instanceof md_document_numerator || sourceRow.md$ instanceof md_command_group || sourceRow.md$ instanceof md_api_service || sourceRow.md$ instanceof md_api_operation || sourceRow.md$ instanceof md_api_resource)
        return {baseRow: sourceRow.parentRow, containerRow: sourceRow.parentRow, editable: true, movable: true}
    if (sourceRow.md$ === md_trigger) {
        return {baseRow: sourceRow, containerRow: sourceRow, editable: false, movable: false}
    }
    if (sourceRow.md$ instanceof md_trigger) {
        let baseRow = sourceRow.parentRow
        while (baseRow && baseRow.md$ !== md_trigger) baseRow = baseRow.parentRow
        if (!baseRow) throw new Error(`Missing trigger base row`)
        return {
            baseRow,
            containerRow: sourceRow.parentRow ?? baseRow,
            editable: true,
            movable: baseRow.parentRow?.parentRow === undefined,
        }
    }
    const parentMd = sourceRow.parentRow?.md$
    if (parentMd === standard && sourceRow.md$ instanceof attr_field) {
        return {editable: true, movable: false}
    }
    if (parentMd === attr_field && sourceRow.md$ instanceof attr_field ||
        parentMd === values && isPredefinedValue(sourceRow.md$)) {
        return {
            baseRow: sourceRow.parentRow,
            containerRow: sourceRow.parentRow,
            editable: true,
            movable: true,
        }
    }
    if (parentMd && isMetadataClassToken(parentMd) && generatedAutoGroupTokens.has(parentMd)) {
        return {editable: false, movable: !isMetadataClassToken(sourceRow.md$)}
    }

    let row: Row<dba_metadata_row> | undefined = sourceRow
    let nearestFolder: Row<dba_metadata_row> | undefined
    while (row) {
        const md = row.md$
        if (!isMetadataClassToken(md)) {
            if (!(md instanceof folder)) break
            nearestFolder ??= row
        }
        if (isMetadataClassToken(md) && generatedAutoGroupTokens.has(md)) break
        if (isMetadataClassToken(md) && terminalBaseTypes.has(md)) {
            const editable = sourceRow !== row
            return {baseRow: row, containerRow: nearestFolder ?? row, editable, movable: editable}
        }
        row = row.parentRow
    }
    return {editable: false, movable: false}
}

function metadataRowNameValue(row: Row<dba_metadata_row>) {
    const md = row.md$
    return isMetadataClassToken(md) ? md.name$ || md.name
        : md instanceof folder ? md.name$
            : md instanceof md_site || md instanceof md_subsystem || md instanceof md_command_group || md instanceof md_document_numerator || md instanceof md_api_service || md instanceof md_api_operation || md instanceof md_api_resource ? md.predefined_name$
                : md instanceof md_trigger
                    ? (md.predefined_name$.endsWith("$") ? md.predefined_name$.slice(0, -1) : md.predefined_name$).split("$").at(-1) ?? ""
                : ""
}

function nextMetadataName(baseRow: Row<dba_metadata_row>, prefix: string) {
    let suffix = 1
    const visit = (rows: Iterable<Row<dba_metadata_row>>) => {
        for (const row of rows) {
            const name = metadataRowNameValue(row)
            if (name.startsWith(prefix)) {
                suffix = Math.max(suffix, (parseInt(name.slice(prefix.length)) || 0) + 1)
            }
            visit(row.children)
        }
    }
    visit(baseRow.children)
    return prefix + suffix
}

function fieldsGroupRow(row: Row<dba_metadata_row> | undefined) {
    if (row?.md$ === attr_field) return row
    if (row?.md$ instanceof attr_field && row.parentRow?.md$ === attr_field) return row.parentRow
}

function fieldGroupRow(row: Row<dba_metadata_row> | undefined) {
    if (row?.md$ === attr_field || row?.md$ === standard) return row
    if (row?.md$ instanceof attr_field &&
        (row.parentRow?.md$ === attr_field || row.parentRow?.md$ === standard)) {
        return row.parentRow
    }
}

function valuesGroupRow(row: Row<dba_metadata_row> | undefined) {
    if (row?.md$ === values) return row
    if (row && isPredefinedValue(row.md$) && row.parentRow?.md$ === values) return row.parentRow
}

function isSettingsValueRow$(row$: Row<dba_metadata_row> | undefined) {
    const group$ = valuesGroupRow(row$)
    const owner$ = group$?.parentRow?.md$
    return !!owner$ && isMetadataClassToken(owner$) && owner$.prototype instanceof md_settings
}

function commandsGroupRow(row: Row<dba_metadata_row> | undefined) {
    if (row?.md$ === commands) return row
    if (row?.md$ instanceof sys_ui_form_command && row.parentRow?.md$ === commands) return row.parentRow
}

function metadataCommandRow(row: Row<dba_metadata_row>): sys_ui_form_command | undefined {
    return row.parentRow?.md$ === commands && row.md$ instanceof sys_ui_form_command ? row.md$ : undefined
}

function commandName(owner$: Md_root, command$: sys_ui_form_command) {
    for (const [name$, candidate$] of Object.entries(owner$.commands_$ ?? {})) {
        if (Object.hasOwn(owner$.commands_$!, name$) && candidate$ === command$) return name$
    }
    throw new Error(`Missing command name: ${owner$.name}`)
}

function metadataValueRow(row: Row<dba_metadata_row>): md_root | undefined {
    return row.parentRow?.md$ === values && row.md$ instanceof md_root ? row.md$ : undefined
}

function valueFieldDefinitionRow(
    valueRow$: Row<dba_metadata_row>,
    field$: attr_field,
): Row<dba_metadata_row> | undefined {
    if (valueRow$.parentRow?.md$ !== values) return
    const ownerRow$ = valueRow$.parentRow.parentRow
    if (!ownerRow$ || !isMetadataClassToken(ownerRow$.md$)) return
    for (const groupRow$ of ownerRow$.children) {
        if (groupRow$.md$ !== attr_field && groupRow$.md$ !== standard) continue
        for (const candidate$ of groupRow$.children) {
            if (candidate$.md$ instanceof attr_field && candidate$.md$.name$ === field$.name$) return candidate$
        }
    }
}

const objectFieldValues$ = Symbol.for("md.object.fieldValues")

function findMetadataRow(
    rows: Iterable<Row<dba_metadata_row>>,
    predicate$: (row$: Row<dba_metadata_row>) => boolean,
): Row<dba_metadata_row> | undefined {
    for (const row$ of rows) {
        if (predicate$(row$)) return row$
        const nested$ = findMetadataRow(row$.children, predicate$)
        if (nested$) return nested$
    }
}

function predefinedValueRootsForFieldRow(row$: Row<dba_metadata_row>, fieldOwner$: Md_root) {
    const rootOwner$ = configuratorClassOwner(fieldOwner$) ?? fieldOwner$
    const ownerRow$ = findMetadataRow(row$.rootRows, candidate$ => candidate$.md$ === rootOwner$)
    if (!ownerRow$) throw new Error(`Missing metadata tree row for ${rootOwner$.name}`)
    const valuesRow$ = [...ownerRow$.children].find(candidate$ => candidate$.md$ === values)
    if (!valuesRow$) return []
    const result$: md_root[] = []
    const visit$ = (rows$: Iterable<Row<dba_metadata_row>>) => {
        for (const candidate$ of rows$) {
            const value$ = candidate$.md$
            if (!isMetadataClassToken(value$) &&
                value$ instanceof md_root &&
                value$.metadata_$ === rootOwner$) {
                result$.push(value$)
            }
            visit$(candidate$.children)
        }
    }
    visit$(valuesRow$.children)
    return result$
}

type StoredFieldLocation = {
    readonly store$: Record<string, unknown>
}

function storedFieldLocations$(
    row$: Row<dba_metadata_row>,
    fieldOwner$: Md_root,
    fieldName$: string,
) {
    const result$: StoredFieldLocation[] = []
    const visited$ = new Set<object>()
    const visit$ = (value$: unknown) => {
        if (!value$ || typeof value$ !== "object" || visited$.has(value$)) return
        visited$.add(value$)
        if (value$ instanceof Ref) {
            visit$(refTarget$(value$ as unknown as Ref<md_persistent>))
            return
        }
        const object$ = value$ as Record<PropertyKey, unknown>
        const store$ = object$[STORE_PATH]
        if (store$ && typeof store$ === "object") {
            const fieldStore$ = store$ as Record<string, unknown>
            if ((value$ as { metadata_$?: Md_root }).metadata_$ === fieldOwner$ &&
                Object.hasOwn(fieldStore$, fieldName$)) {
                result$.push({store$: fieldStore$})
            }
            for (const storedValue$ of Object.values(fieldStore$)) visit$(storedValue$)
            return
        }
        const rowValues$ = object$[objectFieldValues$]
        if (rowValues$ && typeof rowValues$ === "object") {
            for (const storedValue$ of Object.values(rowValues$)) visit$(storedValue$)
            return
        }
        if (Array.isArray(value$) || value$ instanceof Set) {
            for (const storedValue$ of value$) visit$(storedValue$)
            return
        }
        if (value$ instanceof Map) {
            for (const storedValue$ of value$.values()) visit$(storedValue$)
            return
        }
        if (Symbol.iterator in object$) {
            for (const storedValue$ of value$ as Iterable<unknown>) visit$(storedValue$)
            return
        }
        for (const storedValue$ of Object.values(value$)) visit$(storedValue$)
    }
    for (const value$ of predefinedValueRootsForFieldRow(row$, fieldOwner$)) visit$(value$)
    return result$
}

function metadataFieldNameConflict$(
    row$: Row<dba_metadata_row>,
    fieldOwner$: Md_root,
    nextName$: string,
) {
    const ownerRow$ = row$.parentRow?.parentRow
    if (!ownerRow$ || ownerRow$.md$ !== fieldOwner$) {
        throw new Error(`Missing metadata field owner row for ${fieldOwner$.name}`)
    }
    for (const groupRow$ of ownerRow$.children) {
        if (groupRow$.md$ !== standard && groupRow$.md$ !== attr_field) continue
        for (const fieldRow$ of groupRow$.children) {
            if (fieldRow$ !== row$ &&
                fieldRow$.md$ instanceof attr_field &&
                fieldRow$.md$.name$ === nextName$) return true
        }
    }
    return false
}

function applyMetadataFieldRename$(
    row$: Row<dba_metadata_row>, editedFieldOwner$: Md_root, editedField$: attr_field, committedFieldName$: string,
) {
    const nextName$ = editedField$.name$
    const locations$ = storedFieldLocations$(row$, editedFieldOwner$, committedFieldName$)
    for (const {store$: store$} of locations$) {
        if (Object.hasOwn(store$, nextName$)) {
            throw new Error(`Duplicate stored configurator field ${editedFieldOwner$.name}.${nextName$}`)
        }
    }
    for (const {store$: store$} of locations$) {
        store$[nextName$] = store$[committedFieldName$]
        delete store$[committedFieldName$]
    }
    try {
        renameConfiguratorInstanceField(editedFieldOwner$, editedField$, committedFieldName$)
    } catch (error$) {
        for (const {store$: store$} of locations$) {
            store$[committedFieldName$] = store$[nextName$]
            delete store$[nextName$]
        }
        editedField$.name$ = committedFieldName$
        throw error$
    }
    return nextName$
}

function nextFieldName(groupRow: Row<dba_metadata_row>) {
    let suffix = 1
    for (const row of groupRow.children) {
        if (!(row.md$ instanceof attr_field)) continue
        const name = row.md$.name$
        if (name.startsWith("field") && name.endsWith("$")) {
            suffix = Math.max(suffix, (parseInt(name.slice(5, -1)) || 0) + 1)
        }
    }
    return `field${suffix}$`
}

function nextValueName(groupRow: Row<dba_metadata_row>) {
    let suffix = 1
    for (const row of groupRow.children) {
        const md = row.md$
        if (isMetadataClassToken(md) ||
            !(md instanceof md_catalog || md instanceof md_enum || md instanceof md_characteristic_type_plan || md instanceof md_chart_of_accounts)) continue
        const name = md.predefined_name$
        if (name.startsWith("value") && name.endsWith("$")) {
            suffix = Math.max(suffix, (parseInt(name.slice(5, -1)) || 0) + 1)
        }
    }
    return `value${suffix}$`
}

function nextCommandName(groupRow: Row<dba_metadata_row>) {
    const owner$ = groupRow.parentRow?.md$
    if (!owner$ || !isMetadataClassToken(owner$)) throw new Error(`Missing command owner`)
    let suffix$ = 1
    for (const commandRow$ of groupRow.children) {
        if (!(commandRow$.md$ instanceof sys_ui_form_command)) continue
        const name$ = commandName(owner$, commandRow$.md$)
        if (name$.startsWith("command") && name$.endsWith("$")) {
            suffix$ = Math.max(suffix$, (parseInt(name$.slice(7, -1)) || 0) + 1)
        }
    }
    return `command${suffix$}$`
}

function createDynamicMetadataClass(baseType: Md_root, name: string, parent$: Md_root): Md_root {
    const DynamicMetadataClass = class extends baseType {
    }
    Object.defineProperty(DynamicMetadataClass, "name", {value: name})
    Object.defineProperty(DynamicMetadataClass, "spec_$", {
        configurable: true,
        writable: true,
        value: {
            staticFieldValues$: () => ({code$: 0, description$: "", ...accountingDefaults$(baseType)}),
            ...(baseType.prototype instanceof md_union && {types$: () => []}),
        },
    })
    initMetadata(DynamicMetadataClass, true, [], parent$)
    return DynamicMetadataClass
}

type DbaMode = "md" | "sys"
type DbaNavigationState = {
    mode: DbaMode
    mdRow: Row<dba_metadata_row>
    sysRow: Row<dba_tree_row>
}

function readNavigation(form: FForm<Form>, current?: DbaNavigationState): DbaNavigationState {
    const params = new URLSearchParams(location.search)
    const mode = params.get("mode") === "sys" ? "sys" : "md"
    return {
        mode,
        mdRow: findRowByPath(form.metadata_tree$, params.get("md"), metadataRowName) ??
            current?.mdRow ?? form.metadata_tree$.firstRow!,
        sysRow: findRowByPath(form.sys_tree$, params.get("sys"), sysRowName) ??
            current?.sysRow ?? form.sys_tree$.firstRow!,
    }
}

function findSysClassRow(
    rows$: Iterable<Row<dba_tree_row>>,
    classesByRowId$: ReadonlyMap<number, Md_root>,
    target$: Md_root,
): Row<dba_tree_row> | undefined {
    for (const row$ of rows$) {
        if (classesByRowId$.get(row$.id) === target$) return row$
        const nested$ = findSysClassRow(row$.children, classesByRowId$, target$)
        if (nested$) return nested$
    }
}

function writeNavigation(navigation: DbaNavigationState, replace: boolean) {
    const url = new URL(location.href)
    const firstStart$=firstStartNavigation$(url)
    url.search = ""
    url.searchParams.set("mode", navigation.mode)
    url.searchParams.set(
        "md",
        rowPath(navigation.mdRow.rootRows.getById(navigation.mdRow.id) ?? navigation.mdRow, metadataRowName),
    )
    url.searchParams.set("sys", rowPath(navigation.sysRow, sysRowName))
    if (firstStart$) {
        url.searchParams.set("first_start",firstStart$.runId$)
        if (firstStart$.checkpoint$) url.searchParams.set("first_start_after",firstStart$.checkpoint$)
    }
    const href = url.href
    if (href === location.href) return
    history[replace ? "replaceState" : "pushState"](null, "", href)
}

function findRowByPath<R extends object>(tree: RuntimeAttrTree<R>, path: string | null, nameOf: (row: Row<R>) => string): Row<R> {
    let rows: Iterable<Row<R>> & { firstRow: Row<R> | undefined } = tree
    let current = tree.firstRow!
    for (const part of path?.split(">").filter(Boolean) ?? []) {
        let found: Row<R> | undefined
        for (const row of rows) {
            if (nameOf(row) === part) {
                found = row
                break
            }
        }
        if (!found) break
        current = found
        rows = found.children
    }
    return current
}

function rowPath<R extends object>(row: Row<R>, nameOf: (row: Row<R>) => string) {
    const parts: string[] = []
    do {
        parts.unshift(nameOf(row))
        row = row.parentRow!
    } while (row)
    return parts.join(">")
}

function sameRow<R extends object>(left: Row<R> | undefined, right: Row<R> | undefined) {
    return left === right || left?.id === right?.id
}

function metadataRowName(row: Row<dba_metadata_row>) {
    const md = row.md$
    if (isMetadataClassToken(md)) return md.name$ || md.name
    if (md instanceof folder) return md.name$
    if (md instanceof attr_field) return displayMetadataName(md.name$)
    if (md instanceof sys_ui_form_command && row.parentRow?.md$ === commands) {
        const owner$ = row.parentRow.parentRow?.md$
        if (owner$ && isMetadataClassToken(owner$)) return displayMetadataName(commandName(owner$, md))
    }
    if (md instanceof md_command_group || md instanceof md_document_numerator) return `${md.metadata_$.name}.${displayMetadataName(md.predefined_name$)}`
    if (md instanceof md_site || md instanceof md_subsystem) return displayMetadataName(md.predefined_name$)
    if (md instanceof md_catalog || md instanceof md_enum || md instanceof md_characteristic_type_plan || md instanceof md_chart_of_accounts) {
        return displayMetadataName(md.predefined_name$)
    }
    if (md instanceof md_trigger || md instanceof md_api_service || md instanceof md_api_operation || md instanceof md_api_resource) return metadataRowNameValue(row)
    return md.metadata_$.name
}

function sysRowName(row: Row<dba_tree_row>) {
    return row.name$
}

function fillSysTree(form: FForm<Form>) {
    const tree = form.sys_tree$
    tree.clear()
    const classesByRowId$ = new Map<number, Md_root>()

    fillTreeRows(tree, dba_root_layout, classesByRowId$)
    fillTreeRows(tree, md_root, classesByRowId$)
    const classesBySuper$ = new Map<Md_root, Md_root[]>()
    collectClassesBySuper(md_root, classesBySuper$)
    const bySuperRow$ = addTreeRow(tree, by_super, classesByRowId$)
    fillSuperTreeRows(bySuperRow$.children, md_root, classesBySuper$, classesByRowId$)
    return classesByRowId$
}

function addTreeRow(
    rows: { addLast(): Row<dba_tree_row> },
    md: Md_root,
    classesByRowId$: Map<number, Md_root>,
) {
    const row = rows.addLast()
    classesByRowId$.set(row.id, md)
    row.name$ = md.name
    row.description$ = md.description$ || md.name
    row.src_path$ = md.src_path_$ || ""
    return row
}

function fillTreeRows(
    rows: { addLast(): Row<dba_tree_row> },
    md: Md_root,
    classesByRowId$: Map<number, Md_root>,
) {
    const row = addTreeRow(rows, md, classesByRowId$)
    for (const child of Object.values(md.children ?? {})) {
        fillTreeRows(row.children, child, classesByRowId$)
    }
}

function collectClassesBySuper(md: Md_root, classesBySuper$: Map<Md_root, Md_root[]>) {
    for (const child of Object.values(md.children ?? {})) {
        const superClass$ = Object.getPrototypeOf(child) as Md_root
        const children$ = classesBySuper$.get(superClass$)
        if (children$) children$.push(child)
        else classesBySuper$.set(superClass$, [child])
        collectClassesBySuper(child, classesBySuper$)
    }
}

function fillSuperTreeRows(
    rows: { addLast(): Row<dba_tree_row> },
    superClass$: Md_root,
    classesBySuper$: ReadonlyMap<Md_root, readonly Md_root[]>,
    classesByRowId$: Map<number, Md_root>,
) {
    for (const child of classesBySuper$.get(superClass$) ?? []) {
        const row = addTreeRow(rows, child, classesByRowId$)
        fillSuperTreeRows(row.children, child, classesBySuper$, classesByRowId$)
    }
}

function fillSysSpecTree(form: FForm<Form>, md: Md_root) {
    const tree$ = form.sys_spec_tree$
    tree$.clear()
    const spec$ = md.spec_$ as Record<string, unknown>
    const deletedByInit$: string[] = []
    for (const key$ of Object.keys(spec$)) {
        const value$ = spec$[key$]
        if (value$ === 1) {
            deletedByInit$.push(key$)
            continue
        }
        const row$ = tree$.addLast()
        if (Array.isArray(value$)) {
            row$.value$ = `${key$} (array)`
            for (const element$ of value$) {
                const child$ = row$.children.addLast()
                child$.value$ = typeof element$ === "function" ? element$.name : String(element$)
            }
            continue
        }
        if (value$ === null || typeof value$ !== "object") {
            row$.value$ = `${key$} (${String(value$)})`
            continue
        }
        const extends$ = Object.getPrototypeOf(value$) !== Object.prototype
        row$.value$ = `${key$}${extends$ ? " (extends)" : ""}`
        for (const field$ of Object.keys(value$)) {
            const child$ = row$.children.addLast()
            const fieldValue$ = (value$ as Record<string, unknown>)[field$]
            const fieldPresentation$ = Array.isArray(fieldValue$) ? "array" : String(fieldValue$)
            child$.value$ = fieldPresentation$ === "[object Object]"
                ? field$
                : `${field$} (${fieldPresentation$})`
        }
    }
    if (deletedByInit$.length) {
        const deletedRow$ = tree$.addLast()
        deletedRow$.value$ = "deleted by init"
        for (const key$ of deletedByInit$) deletedRow$.children.addLast().value$ = key$
    }
}


type Folder = typeof folder
class folder extends md_object {
    declare name$: string

    static spec_$: any = {
        static$: () => ({to_string$: nameRepresentation$} as const satisfies SpecStatic<Folder>),
        staticFieldValues$: () => ({description$: "Folder", icon$: folderIcon} as const satisfies SpecStatic<Folder>),
        instanceFields$: () => ({name$: {role: attr_scalar, type: sys_pg_name}} as const satisfies SpecFields<Folder>),
    } as const satisfies MdModelClassSpec<Folder>
}

type By_super = typeof by_super
class by_super extends md_object {
    static spec_$: any = {
        staticFieldValues$: () => ({description$: "By super"} as const satisfies SpecStatic<By_super>),
    } as const satisfies MdModelClassSpec<By_super>
}

type Values = typeof values
class values extends md_object {
    static spec_$: any = {
        staticFieldValues$: () => ({description$: "Value", icon$: valuesIcon} as const satisfies SpecStatic<Values>),
    } as const satisfies MdModelClassSpec<Values>
}

type Commands = typeof commands
class commands extends md_object {
    static spec_$: any = {
        staticFieldValues$: () => ({description$: "Command", icon$: circleSmallIcon} as const satisfies SpecStatic<Commands>),
    } as const satisfies MdModelClassSpec<Commands>
}

type Standard = typeof standard
class standard extends md_object {
    static spec_$: any = {
        staticFieldValues$: () => ({description$: "Standard", icon$: attr_standard.icon$} as const satisfies SpecStatic<Standard>),
    } as const satisfies MdModelClassSpec<Standard>
}

type Dba_metadata_row = typeof dba_metadata_row
class dba_metadata_row extends md_object {
    declare md$: MetadataData
    declare types$: attr_type_list_wrapper
    declare posting_design$?: PostingDraft$
    declare accounting_design$?: AccountingDesign$
    declare exchange_content$?: ExchangeContentDraft$
    declare skd_schema_dirty$: boolean
    declare skd_schema_draft$?: unknown
    declare other_changed$: boolean
    declare local_predefined_name$: string
    declare marked_deleted$: boolean
    declare is_new$: boolean
    declare changed$: boolean

    get editable_md_$(): MetadataData {
        // Predefined values in the configurator already own their mutable object target.
        return isRef$(this.md$) ? refTarget$(this.md$) : this.md$
    }

    static spec_$: any = {
        staticFieldValues$: () => ({description$: "DBA Metadata Row"} as const satisfies SpecStatic<Dba_metadata_row>),
        instanceFields$: () => ({
            md$: {role: attr_unknown, type: null},
            types$: {role: attr_type_list, type: md_root},
            posting_design$: {role: attr_unknown, type: null},
            accounting_design$: {role: attr_unknown, type: null},
            exchange_content$: {role: attr_unknown, type: null},
            skd_schema_dirty$: {role: attr_scalar, type: sys_bool},
            skd_schema_draft$: {role: attr_unknown, type: null},
            other_changed$: {role: attr_scalar, type: sys_bool},
            local_predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            marked_deleted$: {role: attr_scalar, type: sys_bool},
            is_new$: {role: attr_scalar, type: sys_bool},
            changed$: {role: attr_scalar, type: sys_bool},
        } as const satisfies SpecFields<Dba_metadata_row>),
    } as const satisfies MdModelClassSpec<Dba_metadata_row>
}

function markChangedUpward(row: Row<dba_metadata_row> | undefined, contentOnly$ = false) {
    while (row) {
        if (!contentOnly$) row.other_changed$ = true
        if (!row.is_new$) row.changed$ = row.other_changed$ || !!row.exchange_content$?.changed$ ||
            [...row.children].some(child$ => child$.changed$ || child$.is_new$)
        row = row.parentRow
    }
}

type Dba_tree_row = typeof dba_tree_row
class dba_tree_row extends md_object {
    declare name$: string
    declare description$: string
    declare src_path$: string

    static spec_$: any = {
        staticFieldValues$: () => ({description$: "DBA Tree Row"} as const satisfies SpecStatic<Dba_tree_row>),
        instanceFields$: () => ({
            name$: {role: attr_scalar, type: sys_string},
            description$: {role: attr_scalar, type: sys_string100},
            src_path$: {role: attr_scalar, type: sys_string},
        } as const satisfies SpecFields<Dba_tree_row>),
    } as const satisfies MdModelClassSpec<Dba_tree_row>
}

type Dba_sys_spec_row = typeof dba_sys_spec_row
class dba_sys_spec_row extends md_object {
    declare value$: unknown

    static spec_$: any = {
        staticFieldValues$: () => ({description$: "DBA Sys Spec Row"} as const satisfies SpecStatic<Dba_sys_spec_row>),
        instanceFields$: () => ({
            value$: {role: attr_unknown, type: null},
        } as const satisfies SpecFields<Dba_sys_spec_row>),
    } as const satisfies MdModelClassSpec<Dba_sys_spec_row>
}

type Form = typeof dba_root_layout

type AddNewFieldParameters = Sys_ui_form_parameters & {
    configuration$: Md_root
    field_owner$: Md_root
    field_roles$: readonly Attr_field[]
}

type AddNewFieldForm = typeof add_new_field
class add_new_field extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters: AddNewFieldParameters) => Promise<unknown>)
    declare parameters$: AddNewFieldParameters
    declare role$: Attr_field | null
    declare value_type$: Md_root | null

    static render_form_$(form: FForm<AddNewFieldForm>) {
        // This configurator editor resolves class tokens in the edited configuration,
        // not in the configuration containing the editor form itself.
        ;(form[STORE_PATH] as {type_resolution_root$?: Md_root}).type_resolution_root$ = form.parameters$.configuration$
        const roles = form.parameters$.field_roles$
        const role = roles.includes(attr_scalar) ? attr_scalar : roles[0]
        if (!role) throw new Error(`Missing available field roles for ${form.parameters$.field_owner$.name}`)
        const typeChoices = fieldTypeChoiceList(form.parameters$, role)
        form.role$ = role
        form.value_type$ = firstChoiceValue(typeChoices)
        const {RoleField$} = form.createMaterializedItems_$(sys_ui_f_field_input)
        const {TypeField$} = form.createMaterializedItems_$(sys_ui_f_field_input)
        const {Form$, createItems_$, createMaterializedItems_$} = form
        const {Content$} = createItems_$(AddNewFieldContent)
        const {CommandBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {CancelButton$, AddFieldButton$} = createMaterializedItems_$(sys_ui_f_button)
        const cancelCommand$ = sys_ui_form_command.adjust_value$({action$: () => form.close$()})
        const addFieldCommand$ = sys_ui_form_command.adjust_value$({
            action$: () => {
                const selectedRole$ = form.role$
                if (!selectedRole$) throw new Error(`Missing configurator field role`)
                const field$ = selectedRole$.adjust_value$() as attr_field
                ;(field$ as any)[STORE_PATH].value_type$ = form.value_type$
                form.close$(field$)
            }
        })
        return <Form$>
            <Content$
                form={form}
                RoleField$={RoleField$}
                TypeField$={TypeField$}
                roleChoices={metadataRoleChoiceList(roles)}
                typeChoices={typeChoices}
            >
                <CommandBar$ class_name$={styles.addFieldMenu} hide_all_actions$ auto_fill$={false}>
                    <CancelButton$ title$="Cancel" command$={cancelCommand$}/>
                    <AddFieldButton$ title$="Add field" default_button$ command$={addFieldCommand$}/>
                </CommandBar$>
            </Content$>
        </Form$>
    }

    static spec_$: any = {
        staticFieldValues$: () => ({description$: "Add field"} as const satisfies SpecStatic<AddNewFieldForm>),
        instanceFields$: () => ({
            role$: {role: attr_type, type: attr_field},
            value_type$: {role: attr_type, type: md_root},
        } as const satisfies SpecFields<AddNewFieldForm>),
    } as const satisfies MdModelClassSpec<AddNewFieldForm>
}

type ConfiguratorFieldInput = MaterializedRuntimeFormItem<typeof sys_ui_f_field_input>

function renderConfiguratorField(
    Field$: ConfiguratorFieldInput,
    props: Omit<Partial<sys_ui_f_field_input>, "data_path$"> & { data_path$: any, key$?: string },
) {
    const {key$, ...fieldProps$} = props
    return <Field$ key={key$} {...fieldProps$}/>
}

function metadataRoleChoiceList(roles: readonly Attr_field[]) {
    return new RuntimeAttrTable<value_list_item_any>(roles.map(value$ => ({
        presentation$: String(value$),
        value$,
    })))
}

function fieldTypeChoiceList(parameters: AddNewFieldParameters, role: Attr_field) {
    if (!metadataFieldTypeGroups.has(role)) {
        throw new Error(`Missing configurator value type mapping for ${role.name}`)
    }
    const groups = metadataFieldTypeGroups.get(role)
    return groups
        ? metadataTypeChoiceList(parameters.configuration$, groups, parameters.field_owner$)
        : new RuntimeAttrTable<value_list_item_any>()
}

function firstChoiceValue(choices: RuntimeAttrTable<value_list_item_any>) {
    return ([...choices][0]?.value$ as Md_root | undefined) ?? null
}

type AddNewFieldContentProps = {
    form: FForm<AddNewFieldForm>
    RoleField$: ConfiguratorFieldInput
    TypeField$: ConfiguratorFieldInput
    roleChoices: RuntimeAttrTable<value_list_item_any>
    typeChoices: RuntimeAttrTable<value_list_item_any>
    children?: ReactNode
}

function AddNewFieldContent({form, RoleField$, TypeField$, roleChoices, typeChoices, children}: AddNewFieldContentProps) {
    const updateTypeField = (role: Attr_field) => {
        const groups = metadataFieldTypeGroups.get(role)
        const choices = fieldTypeChoiceList(form.parameters$, role)
        form.value_type$ = firstChoiceValue(choices)
        TypeField$.list_choice_mode$ = !!groups
        TypeField$.choice_list$ = choices
        TypeField$.read_only$ = !groups
    }
    return <div style={{display: "grid", gap: "1rem"}}>
        {renderConfiguratorField(RoleField$, {
            data_path$: form.path_$.role$,
            title$: "Role",
            list_choice_mode$: true,
            choice_list$: roleChoices,
            clear_button$: false,
            on_change$: () => {
                const nextRole = form.role$
                if (!nextRole || !form.parameters$.field_roles$.includes(nextRole)) {
                    throw new Error(`Invalid configurator field role`)
                }
                updateTypeField(nextRole)
            },
        })}
        {renderConfiguratorField(TypeField$, {
            data_path$: form.path_$.value_type$,
            title$: "Type",
            list_choice_mode$: true,
            choice_list$: typeChoices,
            clear_button$: false,
        })}
        {children}
    </div>
}

function confUnionTypesField(
    form$: FForm<Form>,
    typesPath$: any,
    row$: Row<dba_metadata_row>,
    union$: Md_root,
    onClassNameChange$: () => void,
) {
    const availableTypes$ = union$ === md_ref_union || union$.prototype instanceof md_ref_union
        ? [md_persistent]
        : union$ === md_memory_union || union$.prototype instanceof md_memory_union
            ? [md_memory_object]
            : union$ === md_scalar_ref_union || union$.prototype instanceof md_scalar_ref_union
                ? [md_boolean, md_number, md_string, md_temporal, md_persistent]
                : [md_boolean, md_number, md_string, md_temporal, md_memory_object, md_persistent]
    const configuredChoices$ = metadataTypeChoiceList(
        form$.parameters$.configuration,
        availableTypes$,
        union$,
    )
    const candidateTypes$ = new Set<Md_root>(availableTypes$)
    for (const choice$ of configuredChoices$) candidateTypes$.add(choice$.value$ as Md_root)
    for (const type$ of row$.types$) candidateTypes$.add(type$.value$)
    const choiceList$ = new RuntimeAttrTable<value_list_item_any>([...candidateTypes$]
        .map(value$ => ({presentation$: String(value$), value$}))
        .sort((left$, right$) => left$.presentation$.localeCompare(right$.presentation$)))
    const {Field$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
    return renderConfiguratorField(Field$, {
        key$: `metadata-union-types-${row$.id}`,
        data_path$: typesPath$,
        title$: "Types",
        text_edit$: false,
        clear_button$: false,
        choice_list$: choiceList$,
        available_types$: new RuntimeAttrList<Md_root, Md_root>(availableTypes$),
        on_change$: () => {
            projectConfiguratorUnionTypes(union$, [...row$.types$].map(typeRow$ => typeRow$.value$))
            markChangedUpward(row$)
            onClassNameChange$()
        },
    })
}

type TestLockWholeInterfaceForm = typeof test_lock_whole_interface
class test_lock_whole_interface extends md_form {
    declare parameters$: Sys_ui_form_parameters

    static render_form_$(form: FForm<TestLockWholeInterfaceForm>) {
        const {Form$} = form
        return <Form$ class_name$={styles.testLockWholeInterfaceForm}>
            <FormDiv class_name$={styles.testLockWholeInterfaceContent}>
                <button type="button" onClick={() => form.close$()}>OK</button>
            </FormDiv>
        </Form$>
    }

    static spec_$: any = {
        staticFieldValues$: () => ({description$: "Lock whole interface"} as const satisfies SpecStatic<TestLockWholeInterfaceForm>),
    } as const satisfies MdModelClassSpec<TestLockWholeInterfaceForm>
}


function metadataSiteChoices$(root$: Row<dba_metadata_row>, scopedForm$?: typeof md_form) {
    const group$ = [...root$.children].find(row$ => row$.md$ === md_site)
    const choices$: md_site[] = []
    if (!group$ || group$.marked_deleted$) return choices$
    for (const row$ of group$.children) {
        const site$ = row$.md$
        if (!row$.marked_deleted$ && site$ instanceof md_site && (!scopedForm$ || includesSiteList$(scopedForm$.sites$, site$)))
            choices$.push(site$)
    }
    return choices$
}

function confField(
    form$: FForm<Form>,
    currentRowPath: any,
    field$: attr_field,
    owner$: Md_root,
    row$: Row<dba_metadata_row>,
    onClassNameChange$: () => void,
    onTypeOpening$: (target$: Md_root) => void,
    onMetadataRowOpening$: (target$: Row<dba_metadata_row>) => void,
) {
    let title$ = field$.description$ || identifierCaption$(field$.name$)
    if (field$.name$ in {sites$: 1} && isConfigurationApplicationUser$(row$.md$, form$.parameters$.configuration)) {
        const {ApplicationUserSites$} = form$.createMaterializedItems_$(Decoration)
        return <ApplicationUserSites$ key={`metadata-field-${row$.id}-sites$`} title$="Sites: All sites (required)"/>
    }
    const standardRule$ = standardAttributeRuleForMetadataRow(row$)
    const fieldTypeGroups$ = fieldTypeGroupsForMetadataRow(row$)
    const editsStyleName$ = isMetadataClassToken(row$.md$) && row$.md$.prototype instanceof md_style && field$.name$ in {name$: 1}
    const editsContainerValueName$ = (row$.md$ instanceof md_command_group || row$.md$ instanceof md_document_numerator) && field$.name$ in {predefined_name$: 1}
    const isValueType$ = field$.name$ in {value_type$: true}
    const isValueRow$ = row$.parentRow?.md$ === values || isPredefinedValue(row$.md$)
    const editedField$ = row$.md$ instanceof attr_field ? row$.md$ : undefined
    const representationOwner$ = editedField$ ? metadataFieldOwner(row$) : undefined
    const editsRepresentation$ = !!editedField$ && field$.name$ in {included_in_representation$: 1}
    const representationError$ = editedField$ && representationOwner$ ? representationFieldError$(representationOwner$, editedField$) : undefined
    if (editsRepresentation$ && representationError$ && !isRepresentationField$(representationOwner$!, editedField$!)) return null
    if (editsRepresentation$ && representationError$) title$ += ` — ${representationError$}`
    if (editedField$ && field$.name$ in {indexing$: 1} && (fieldIndexBytes$(editedField$) === undefined || !(metadataFieldOwner(row$)?.prototype instanceof md_persistent))) return null
    if (editedField$ && field$.name$ in {choice_parameters$: 1, choice_parameter_links$: 1}) {
        if (editedField$.value_type$?.prototype instanceof md_memory_union) return null
        const ownerType$ = metadataFieldOwner(row$)
        if (!ownerType$) throw new Error("Choice policy attribute has no owner class")
        const links$ = field$.name$ in {choice_parameter_links$: 1}
        const buttons$ = form$.createMaterializedItems_$(sys_ui_f_button)
        const ChoicePolicy$ = links$ ? buttons$.ChoiceParameterLinks$ : buttons$.ChoiceParameters$
        return <ChoicePolicy$ key={`choice-policy-${row$.id}-${field$.name$}`} command$={sys_ui_form_command.adjust_value$({
            title$: links$ ? "Choice parameter links..." : "Choice parameters...",
            action$: async () => {
                const result$ = await editChoicePolicy$(editedField$, ownerType$, links$, form$)
                if (!result$) return
                if (links$) editedField$.choice_parameter_links$ = result$.choice_parameter_links$
                else editedField$.choice_parameters$ = result$.choice_parameters$
                markChangedUpward(row$)
                onClassNameChange$()
            },
        })}/>
    }
    const editsTriggerName$ = row$.md$ instanceof md_trigger && field$.name$ in {predefined_name$: true}
    const trigger$ = row$.md$ instanceof md_trigger || row$.md$ instanceof md_api_operation ? row$.md$ : undefined
    const editsTriggerIoType$ = !!trigger$ && (owner$ === md_trigger || owner$ === md_api_operation) &&
        field$ instanceof attr_type && field$.name$ in {in_type$: true, out_type$: true}
    if (editedField$?.metadata_$ === attr_dynamic_view && typeof editedField$.value_type$ === "function") {
        const source$ = (editedField$.value_type$ as unknown as () => MdJsonInstance<md_dynamic_view>)()
        ;(editedField$ as any)[STORE_PATH].value_type$ = md_dynamic_view.adjust_value$(
            source$,
            form$.parameters$.configuration,
        )
    }
    const fieldValue$ = (row$.md$ as unknown as Record<string, unknown>)[field$.name$]
    const listTarget$ = owner$ === md_command && field$.name$ in {list_target$: 1, creation_target$: 1}
    const commandFieldId$ = owner$ === md_command && field$.name$ in {filter_field_id$: 1, trigger_field_id$: 1}
    const commandClass$ = row$.md$ as unknown as typeof md_command
    const commandInput$ = commandFieldId$ && (field$.name$ in {filter_field_id$: 1} ? commandClass$.list_target$ : commandTrigger$(commandClass$)?.in_type$)
    const editsNumeratorType$ = row$.md$ instanceof md_document_numerator && field$.name$ in {code_type$: 1}
    const functionName$ = !isValueType$ && !editsTriggerIoType$ && !editsNumeratorType$ && !listTarget$ && typeof fieldValue$ === "function"
        ? fieldValue$.name
        : undefined
    const readOnly$ = !isValueRow$ && (Object.isFrozen((row$.md$ as any)[STORE_PATH]) ||
        field$.frozen$ === true || functionName$ !== undefined || row$.parentRow?.md$ === standard && (
        field$.name$ in {name$: true} ||
        isValueType$ && !standardRule$?.allowedTypeGroups
    ) || isValueType$ && fieldTypeGroups$ === null)
    const ensureTrailingDollar$ = editsTriggerName$ || owner$ === attr_field && field$.name$ in {name$: true} ||
        (owner$ === md_persistent || owner$.prototype instanceof md_persistent ||
            owner$ === md_site || owner$.prototype instanceof md_site ||
            owner$ === md_subsystem || owner$.prototype instanceof md_subsystem ||
            owner$ === md_command_group || owner$.prototype instanceof md_command_group || owner$ === md_document_numerator || owner$.prototype instanceof md_document_numerator ||
            owner$ === md_trigger || owner$.prototype instanceof md_trigger ||
            owner$ === md_api_service || owner$ === md_api_operation || owner$ === md_api_resource) && field$.name$ in {predefined_name$: true}
    const updatesDescription$ = field$.name$ in {name$: true, predefined_name$: true} &&
        (!(row$.md$ instanceof md_command_group) || !row$.md$.description$ ||
            row$.md$.description$ === metadataDescription(row$.md$.predefined_name$) ||
            row$.md$.description$ === displayMetadataName(row$.md$.predefined_name$))
    const valueType$ = field$.value_type$
    const editedListValueField$ = editedField$ instanceof attr_collection_list &&
    editedField$.value_type$?.prototype instanceof value_list_item_any
        ? editedField$.value_type$.fields_$.value$
        : undefined
    const checkbox$ = valueType$ && (
        valueType$ === md_boolean || valueType$.prototype instanceof md_boolean ||
        (valueType$ === md_number || valueType$.prototype instanceof md_number) &&
        (valueType$ as typeof md_number).mode$ === sys_number_mode.checkbox$
    )
    const dataPath$ = editsTriggerName$
        ? form$.items$.MetadataTree.path$.current_data$!.local_predefined_name$
        : editsTriggerIoType$
            ? currentRowPath[field$.name$]
        : functionName$ ?? (isValueType$ && editedListValueField$
        ? currentRowPath.value_type$.fields_$.value$.value_type$
        : currentRowPath[field$.name$])
    if (checkbox$) {
        const checkboxes$ = form$.createMaterializedItems_$(sys_ui_f_field_check_box)
        const sliceToggle$ = owner$ === md_independent_info_register && field$.name$ in {enable_totals_slice_first$: 1, enable_totals_slice_last$: 1}
        const Field$ = sliceToggle$ ? checkboxes$[field$.name$] : checkboxes$.Field$
        const enabled$ = !sliceToggle$ || independentRegisterPeriodicity$(row$.md$ as typeof md_independent_info_register) !== sys_info_register_periodicity.nonperiodic$
        return <Field$ enabled$={enabled$}
            key={`metadata-field-${row$.id}-${field$.name$}`}
            data_path$={dataPath$}
            title$={title$}
            read_only$={readOnly$}
            three_state$={valueType$ === md_number || valueType$.prototype instanceof md_number}
            on_change$={() => {
                markChangedUpward(row$)
                row$.accounting_design$?.settingsChanged$()
                onClassNameChange$()
            }}
        />
    }
    const {Field$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
    const subsystemType$ = valueType$ &&
    (valueType$ === md_subsystem || valueType$.prototype instanceof md_subsystem)
        ? valueType$ as typeof md_subsystem
        : undefined
    const stringType$ = valueType$ && (valueType$ === md_string || valueType$.prototype instanceof md_string)
        ? valueType$ as typeof md_string
        : undefined
    const stringLimit$ = stringType$ ? Math.abs(Number(stringType$.length$) || 0) : 0
    const valueTypeChoiceGroups$ = standardRule$?.allowedTypeGroups ?? fieldTypeGroups$
    const valueTypeFieldOwner$ = isValueType$ && valueTypeChoiceGroups$ ? metadataFieldOwner(row$) : undefined
    const editedFieldOwner$ = editedField$ ? metadataFieldOwner(row$) : undefined
    const editsFieldName$ = !!editedField$ && field$.name$ in {name$: true}
    const valueFieldRow$ = valueFieldDefinitionRow(row$, field$)
    const siteChoiceMode$ = field$ instanceof attr_ref_list && field$.name$ in {sites$: true, main_form_sites$: true}
    const dynamicViewChoiceMode$ = isValueType$ && editedField$?.metadata_$ === attr_dynamic_view
    let committedFieldName$ = editedField$?.name$
    let committedFieldType$ = editedListValueField$?.value_type$ ?? editedField$?.value_type$
    if (isValueType$ && valueTypeChoiceGroups$ && !valueTypeFieldOwner$) {
        throw new Error(`Missing configurator field owner for ${row$.md$}`)
    }
    const subsystemTypes$: (typeof md_subsystem)[] = []
    const subsystemValues$: md_subsystem[] = []
    if (subsystemType$) {
        for (const type$ of Object.values(form$.parameters$.configuration.children)) {
            if (type$ !== md_subsystem && !(type$.prototype instanceof md_subsystem)) continue
            subsystemTypes$.push(type$ as typeof md_subsystem)
            for (const value$ of Object.values(type$.values_$)) {
                if (!(value$ instanceof md_subsystem)) {
                    throw new Error(`Invalid subsystem value ${type$.name}`)
                }
                subsystemValues$.push(value$)
            }
        }
        subsystemValues$.sort((left$, right$) => String(left$).localeCompare(String(right$)))
    }
    const apiResourceChoice$ = row$.md$ instanceof md_api_operation && valueType$ === md_api_resource
    const apiResources$: md_api_resource[] = []
    if (apiResourceChoice$) {
        const service$ = (row$.md$ as md_api_operation).service$
        const collect$ = (rows$: Iterable<Row<dba_metadata_row>>) => {
            for (const candidate$ of rows$) {
                if (candidate$.marked_deleted$) continue
                if (candidate$.md$ instanceof md_api_resource && candidate$.md$.service$ === service$) apiResources$.push(candidate$.md$)
                collect$(candidate$.children)
            }
        }
        collect$(form$.metadata_tree$)
    }
    const apiEmbedType$ = row$.md$ instanceof md_api_resource && field$ instanceof attr_ref &&
        (valueType$ === md_site || valueType$ === md_dynamic_view) ? valueType$ as typeof md_persistent : undefined
    const commandValueBase$ = owner$ === md_command && (valueType$ === md_command_group || valueType$ === md_trigger)
        ? valueType$ : undefined
    const commandValues$ = new Set<md_command_group | md_trigger>()
    if (commandValueBase$) {
        if (commandValueBase$ === md_command_group)
            for (const group$ of Object.values(sys_command_group.values_$)) if (group$ instanceof md_command_group) commandValues$.add(group$)
        const collect$ = (rows$: Iterable<Row<dba_metadata_row>>) => {
            for (const candidate$ of rows$) {
                if (candidate$.marked_deleted$) continue
                const value$ = candidate$.md$
                if (commandValueBase$ === md_command_group && value$ instanceof md_command_group ||
                    commandValueBase$ === md_trigger && value$ instanceof md_trigger && value$.trigger_type$ === sys_trigger_type.custom_trigger$)
                    commandValues$.add(value$)
                collect$(candidate$.children)
            }
        }
        collect$(form$.metadata_tree$)
    }
    const pruneFormSites$ = () => {
        if (field$.name$ in {sites$: 1} && isMetadataClassToken(row$.md$) && row$.md$.prototype instanceof md_form) {
            const formType$ = row$.md$ as typeof md_form
            for (const scope$ of [...formType$.main_form_sites$]) {
                if (!includesSiteList$(formType$.sites$, scope$.value$)) scope$.delete()
            }
        }
    }
    const numberingChoices$ = () => {
        if (valueType$ === sys_document_codes_periodicity && isMetadataClassToken(row$.md$)) {
            const codeType$ = row$.md$.fields_$.code$?.value_type$
            const choices$ = Object.values(sys_codes_periodicity.values_$).filter(value$ => value$ instanceof sys_codes_periodicity).map(value$ => ({presentation$: value$.description$, value$: value$ as md_document_numerator | sys_codes_periodicity}))
            const group$ = [...[...form$.metadata_tree$][0].children].find(child$ => child$.md$ === md_document_numerator)
            for (const child$ of group$?.children ?? []) {
                const value$ = child$.md$
                if (child$.marked_deleted$ || !(value$ instanceof md_document_numerator) || !codeType$ || value$.code_type$ !== codeType$) continue
                choices$.push({value$, presentation$: displayMetadataName(value$.predefined_name$) + " · " + value$.codes_periodicity$.description$ + " · " + codeType$.name$})
            }
            return choices$
        }
        if (editsNumeratorType$)
            return [...new Set([...Object.values(md_root.children), ...Object.values(form$.parameters$.configuration.children)])]
                .filter(numberingCodeType$).map(value$ => ({value$, presentation$: value$.name$}))
    }
    const numberingList$ = numberingChoices$()
    const subsystemIcon$ = row$.md$ instanceof md_subsystem && field$.name$ in {picture$: 1}
    const listChoiceProps$ = subsystemIcon$ ? {
        list_choice_mode$: true, choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "Default", value$: "", picture$: sys_ui_picture.adjust_value$({icon$: fileTree})},
            ...Object.entries(subsystemPictures$()).map(([value$, icon$]) => ({
                value$, presentation$: identifierCaption$(value$.replace(/-outline$/, "").replaceAll("-", "_")),
                picture$: sys_ui_picture.adjust_value$({icon$}),
            })),
        ]),
    } : numberingList$ ? {list_choice_mode$: true, choice_list$: new RuntimeAttrTable<value_list_item_any>(numberingList$)} : commandValueBase$ ? {
        list_choice_mode$: true, choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: commandValueBase$.empty_value_$},
            ...[...commandValues$].map(value$ => {
                const title$ = value$.description$ || String(value$)
                const category$ = value$ instanceof md_command_group && value$.category$.description$
                return {presentation$: category$ ? `${category$}.${title$}` : title$, value$}
            }),
        ]),
    } : commandFieldId$ ? {
        list_choice_mode$: true, choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: 0},
            ...valuesIncludingInherited(commandInput$ ? commandInput$.fields_$ : {}).filter(candidate$ =>
                commandFieldAccepts$(commandClass$, candidate$, field$.name$ in {trigger_field_id$: 1}))
                .map(candidate$ => ({presentation$: candidate$.description$ || candidate$.name$, value$: metadataFieldId$(candidate$)})),
        ]),
    } : listTarget$ ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: fieldValue$ === undefined ? undefined : null},
            ...Object.values(form$.parameters$.configuration.children).filter(type$ => field$.name$ in {creation_target$: 1} ? type$.prototype instanceof md_persistent : isCommandListTarget$(type$))
                .map(value$ => ({presentation$: String(value$), value$}))
                .sort((left$, right$) => left$.presentation$.localeCompare(right$.presentation$)),
        ]),
    } : apiResourceChoice$ ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: md_api_resource.empty_value_$},
            ...apiResources$.map(value$ => ({presentation$: value$.description$ || value$.predefined_name$, value$})),
        ]),
    } : apiEmbedType$ ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: apiEmbedType$.empty_value_$},
            ...[...apiEmbedType$.instances_$.values()].filter(value$ => value$ !== apiEmbedType$.empty_value_$)
                .map(value$ => ({presentation$: String(value$), value$})),
        ]),
    } : editsTriggerIoType$ ? {
        list_choice_mode$: true,
        choice_list$: metadataTypeChoiceList(
            form$.parameters$.configuration,
            [md_memory_object],
            form$.parameters$.configuration,
            type$ => type$.parent_$ === form$.parameters$.configuration,
        ),
    } : isValueType$ && valueTypeChoiceGroups$ ? {
        list_choice_mode$: true,
        choice_list$: metadataTypeChoiceList(
            form$.parameters$.configuration,
            valueTypeChoiceGroups$,
            valueTypeFieldOwner$!,
            type$ => (standardRule$?.typeFilter$?.(type$) ?? true) && (!isSharedScalar$(type$) ||
                !editedField$ || allowsSharedRegisterValue$(valueTypeFieldOwner$!, editedField$)),
        ),
    } : subsystemType$ ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: md_subsystem.empty_value_$},
            ...subsystemValues$.map(value$ => {
                const parent$ = value$.parent$
                return {
                    presentation$: parent$ === parent$.metadata_$.empty_value_$
                        ? String(value$)
                        : `${value$} (${parent$.fullName$()})`,
                    value$,
                }
            }),
        ]),
    } : owner$ === md_document && field$.name$ in {register_records_deletion$: 1, register_records_writing_on_post$: 1} ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>(
            (field$.name$ === "register_records_deletion$" ? deletionModes$ : writingModes$)
                .map(value$ => ({presentation$: value$, value$}))),
    } : owner$ === md_independent_info_register && valueType$ === sys_info_register_periodicity ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>(Object.values(sys_info_register_periodicity.values_$)
            .filter(value$ => value$ !== sys_info_register_periodicity.recorder_position$)
            .map(value$ => ({presentation$: String(value$), value$}))),
    } : valueType$ === sys_trigger_type ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>(Object.values(sys_trigger_type.values_$)
            .filter(value$ => value$ !== sys_trigger_type.api$)
            .map(value$ => ({presentation$: String(value$), value$}))),
    } : valueType$ === sys_bool_null ? {
        list_choice_mode$: true,
        choice_list$: new RuntimeAttrTable<value_list_item_any>([
            {presentation$: field$.name$ in {required$: 1} && editedField$ && editedFieldOwner$
                ? editedField$ instanceof attr_standard && standardFieldRequiredByDefault$(editedFieldOwner$, editedField$.name$)
                    ? "Auto (Yes)" : "Auto (No)"
                : "Auto", value$: null},
            {presentation$: "Yes", value$: true},
            {presentation$: "No", value$: false},
        ]),
    } : {}
    const triggerEventSource$ = !!trigger$ && owner$ === md_trigger &&
        field$ instanceof attr_type_list && field$.name$ in {event_source$: 1}
    let typeListChoiceProps$ = {}
    const commandTypes$ = owner$ === md_command && field$ instanceof attr_type_list && field$.name$ in {parameter_types$: 1}
    if (triggerEventSource$ || commandTypes$) {
        if (!(fieldValue$ instanceof Tree)) throw new Error(`Invalid metadata type list: ${field$.name$}`)
        const configuration$ = form$.parameters$.configuration
        const objectTypes$ = [md_catalog, md_document, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts, md_settings]
        const writeEvent$ = trigger$ instanceof md_trigger &&
            (trigger$.trigger_type$ === sys_trigger_type.before_write$ || trigger$.trigger_type$ === sys_trigger_type.on_write$)
        const availableTypes$ = commandTypes$ ? [md_persistent, md_catalog, md_document, md_enum, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts] :
            trigger$ instanceof md_trigger &&
            (trigger$.trigger_type$ === sys_trigger_type.posting$ || trigger$.trigger_type$ === sys_trigger_type.undo_posting$) ? [md_document] :
            writeEvent$ ? [...objectTypes$, md_independent_info_register, md_info_register, md_accumulation_register, md_turnover_register, md_accounting_register] : objectTypes$
        const candidateTypes$ = Object.values(configuration$.children).filter(type$ =>
            type$.parent_$ === configuration$ && availableTypes$.some(availableType$ =>
                type$ === availableType$ || type$.prototype instanceof availableType$))
        typeListChoiceProps$ = {
            text_edit$: false,
            clear_button$: false,
            choice_list$: new RuntimeAttrTable<value_list_item_any>((commandTypes$ ? [...availableTypes$, ...candidateTypes$] : candidateTypes$)
                .map(value$ => ({presentation$: String(value$), value$}))
                .sort((left$, right$) => left$.presentation$.localeCompare(right$.presentation$))),
            available_types$: new RuntimeAttrList<Md_root, Md_root>(availableTypes$),
        }
    }

    return renderConfiguratorField(Field$, {
        key$: `metadata-field-${row$.id}-${field$.name$}`,
        data_path$: dataPath$,
        title$: title$,
        read_only$: readOnly$,
        ...(editsTriggerName$ ? {clear_button$: false} : {}),
        ...listChoiceProps$,
        ...(editsRepresentation$ && representationError$ ? {
            clear_button$: false,
            text_edit$: false,
        } : {}),
        ...typeListChoiceProps$,
        on_start_choice$: dynamicViewChoiceMode$ ? event$ => {
            event$.standard_processing$ = false
            const attributeType$ = editedField$.value_type$
            if (!(attributeType$ instanceof md_dynamic_view)) throw new Error("Dynamic View attribute is not materialized")
            void openDynamicViewProperties$(
                attributeType$,
                form$.parameters$.configuration,
                {
                    owner$: form$,
                    title$: title$,
                    window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                    view_mode$: ui_enum_form_view_mode.floating$,
                },
            ).then((result$: unknown) => {
                if (!(result$ instanceof md_dynamic_view)) return
                ;(editedField$ as any)[STORE_PATH].value_type$ = result$
                markChangedUpward(row$)
                onClassNameChange$()
            })
        } : siteChoiceMode$ ? event$ => {
            event$.standard_processing$ = false
            const currentSites$ = (row$.md$ as unknown as Record<string, unknown>)[field$.name$]
            if (!(currentSites$ instanceof Tree) || !valueType$) {
                throw new Error(`Invalid sites collection ${owner$.name}.${field$.name$}`)
            }
            const selectedSites$ = new Set([...currentSites$].map(row$ => row$.value$))
            const Collection$ = currentSites$.constructor as new (
                json$?: Iterable<unknown>,
                materializeRow$?: (json$?: unknown) => object,
            ) => Tree<any>
            const scopedForm$ = field$.name$ in {main_form_sites$: 1} ? row$.md$ as typeof md_form : undefined
            const choices$ = metadataSiteChoices$(form$.metadata_tree$.firstRow!, scopedForm$)
            const collection$ = new Collection$(
                choices$.map(value$ => ({
                    check$: selectedSites$.has(value$),
                    value$,
                })),
                json$ => valueType$.adjust_value$(json$),
            )
            const collectionViewForm$ = form$.layout_states_$?.manager$?.form_class_$?.standard_forms_$?.sys_ui_collection_view
            if (!collectionViewForm$) throw new Error("Collection view form is unavailable")
            void collectionViewForm$.open_$({
                collection$,
                attribute_form$: "list",
                row_type$: valueType$,
                check_mode$: true,
                owner$: form$,
                title$: title$,
                window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                view_mode$: ui_enum_form_view_mode.floating$,
            }).then((result$: unknown) => {
                if (result$ instanceof Tree) {
                    ;(row$.md$ as unknown as Record<string, unknown>)[field$.name$] = [...result$]
                        .filter(resultRow$ => resultRow$.check$ === true)
                        .map(resultRow$ => resultRow$.value$)
                    pruneFormSites$()
                    markChangedUpward(row$)
                    onClassNameChange$()
                }
            })
        } : undefined,
        on_opening$: isValueType$ && !dynamicViewChoiceMode$ || valueFieldRow$ ? event$ => {
            event$.standard_processing$ = false
            if (valueFieldRow$) {
                onMetadataRowOpening$(valueFieldRow$)
            } else if (isValueType$) {
                const target$ = editedListValueField$?.value_type$ ??
                    (row$.md$ as unknown as Record<string, unknown>)[field$.name$]
                if (isMetadataClassToken(target$ as MetadataData)) onTypeOpening$(target$ as Md_root)
            }
        } : undefined,
        on_text_edit_end$: editsStyleName$ || ensureTrailingDollar$ || (editsFieldName$ && editedFieldOwner$) ? async event$ => {
            if (ensureTrailingDollar$) {
                const text$ = event$.text$.replaceAll("$", "")
                event$.text$ = `${stringLimit$ ? text$.slice(0, Math.max(0, stringLimit$ - 1)) : text$}$`
            }
            if (editsStyleName$ && [...form$.metadata_tree$.iterate(true)].some(other$ => !other$.marked_deleted$ &&
                other$.md$ !== row$.md$ && isMetadataClassToken(other$.md$) && other$.md$.prototype instanceof md_style && other$.md$.name$ === event$.text$)) {
                event$.standard_processing$ = false
                event$.validation_error$ = `Style "${event$.text$}" already exists.`
            }
            if (editsContainerValueName$ && event$.text$ !== fieldValue$ && [...row$.parentRow!.children].some(other$ => other$.id !== row$.id &&
                !other$.marked_deleted$ && (other$.md$ instanceof md_command_group || other$.md$ instanceof md_document_numerator) && other$.md$.predefined_name$ === event$.text$)) {
                event$.standard_processing$ = false
                const kind$ = row$.md$ instanceof md_document_numerator ? "Document numerator" : "Command group"
                event$.validation_error$ = `${kind$} "${displayMetadataName(event$.text$)}" already exists.`
            }
            if (editsFieldName$ && editedFieldOwner$) {
                const nextName$ = event$.text$
                if (nextName$ !== committedFieldName$) {
                    if (row$.parentRow?.md$ === attr_field && reservedStandardAttributeName(editedFieldOwner$, nextName$)) {
                        event$.standard_processing$ = false
                        event$.validation_error$ =
                            `Field "${displayMetadataName(nextName$)}" is reserved for a standard attribute.`
                    } else if (metadataFieldNameConflict$(row$, editedFieldOwner$, nextName$) ||
                        storedFieldLocations$(row$, editedFieldOwner$, nextName$).length) {
                        event$.standard_processing$ = false
                        event$.validation_error$ = `Field "${displayMetadataName(nextName$)}" already exists.`
                    }
                }
            }
        } : undefined,
        on_choice_processing$: editsRepresentation$ && editedField$ && representationOwner$ && representationError$ ? async event$ => {
            if (event$.selected_value$ !== true && !isRepresentationField$(representationOwner$, editedField$, event$.selected_value$ ?? null)) return
            event$.standard_processing$ = false
            await doQueryBox$(representationError$, ui_enum_question_dialog_mode.ok$, undefined, undefined, "Invalid representation", undefined, {owner$: form$})
        } : isValueType$ && editedField$ && editedFieldOwner$ ? async event$ => {
            if (Object.is(event$.selected_value$, committedFieldType$)) return
            if (isRepresentationField$(editedFieldOwner$, editedField$)) {
                const error$ = representationFieldError$(editedFieldOwner$, editedField$, event$.selected_value$ as Md_root)
                if (error$) {
                    event$.standard_processing$ = false
                    await doQueryBox$(error$, ui_enum_question_dialog_mode.ok$, undefined, undefined, "Invalid representation", undefined, {owner$: form$})
                    return
                }
            }
            const storedFields$ = storedFieldLocations$(row$, editedFieldOwner$, editedField$.name$)
            if (!storedFields$.length) return
            const buttons$ = new RuntimeAttrTable<value_list_item_any>([
                {presentation$: "OK", value$: true},
                {presentation$: "Cancel", value$: false},
            ])
            const count$ = storedFields$.length
            const answer$ = await doQueryBox$(
                `Changing the field type will clear ${count$} field${count$ === 1 ? "" : "s"} in predefined values. Continue?`,
                buttons$,
                0,
                true,
                "Change field type",
                undefined,
                {owner$: form$},
            )
            if (answer$ !== true) event$.standard_processing$ = false
        } : undefined,
        on_change$: () => {
            pruneFormSites$()
            if (owner$ === md_independent_info_register && field$.name$ in {periodicity$: 1}) {
                const register$ = row$.md$ as typeof md_independent_info_register
                const calendar$ = independentRegisterPeriodicity$(register$) !== sys_info_register_periodicity.nonperiodic$
                if (!calendar$) Object.assign(register$, {enable_totals_slice_first$: false, enable_totals_slice_last$: false})
                for (const name$ of Object.keys({enable_totals_slice_first$: 1, enable_totals_slice_last$: 1})) {
                    const checkbox$ = form$.items$[name$]
                    if (checkbox$) checkbox$.enabled$ = calendar$
                }
            }
            if (editsTriggerName$) {
                const trigger$ = row$.md$ as md_trigger
                const localName$ = row$.local_predefined_name$
                if (!localName$) throw new Error(`Trigger local name is empty`)
                const groupRow$ = row$.parentRow
                if (groupRow$?.md$ !== md_trigger) throw new Error(`Missing trigger group for ${trigger$.predefined_name$}`)
                const ownerCandidate$ = groupRow$.parentRow?.md$
                const owner$ = ownerCandidate$ && ownerCandidate$ !== form$.parameters$.configuration &&
                    isMetadataClassToken(ownerCandidate$)
                    ? ownerCandidate$
                    : undefined
                ;(trigger$ as any)[STORE_PATH].predefined_name$ = owner$
                    ? `${owner$.name}$${localName$}`
                    : localName$
            }
            if (updatesDescription$) {
                const described$ = row$.md$ as MetadataData & {
                    name$?: string
                    predefined_name$?: string
                    description$?: string
                }
                if (typeof described$.description$ === "string") {
                    const name$ = field$.name$ in {name$: true}
                        ? described$.name$
                        : editsTriggerName$ ? row$.local_predefined_name$ : described$.predefined_name$
                    described$.description$ = metadataDescription(name$ || "")
                }
            }
            if (editedField$ && editedFieldOwner$ && editsFieldName$ &&
                committedFieldName$ && editedField$.name$ !== committedFieldName$) {
                committedFieldName$ = applyMetadataFieldRename$(row$, editedFieldOwner$, editedField$, committedFieldName$)
            }
            const currentEditedFieldType$ = editedListValueField$?.value_type$ ?? editedField$?.value_type$
            if (editedField$ && editedFieldOwner$ && isValueType$ &&
                !Object.is(currentEditedFieldType$, committedFieldType$)) {
                const locations$ = storedFieldLocations$(row$, editedFieldOwner$, editedField$.name$)
                const previousValues$ = locations$.map(({store$: store$}) => ({store$: store$, value$: store$[editedField$.name$]}))
                try {
                    for (const {store$: store$} of locations$) delete store$[editedField$.name$]
                    refreshConfiguratorInstanceFieldDescriptor(editedFieldOwner$, editedField$)
                } catch (error$) {
                    for (const {store$: store$, value$: value$} of previousValues$) store$[editedField$.name$] = value$
                    if (committedFieldType$ !== undefined) {
                        if (editedListValueField$) editedListValueField$.value_type$ = committedFieldType$
                        else editedField$.value_type$ = committedFieldType$
                    }
                    refreshConfiguratorInstanceFieldDescriptor(editedFieldOwner$, editedField$)
                    throw error$
                }
                committedFieldType$ = currentEditedFieldType$
            }
            markChangedUpward(row$)
            row$.accounting_design$?.settingsChanged$()
            onClassNameChange$()
        },
    })
}

function confRoleField(form$: FForm<Form>, currentRowPath: any) {
    const {Field$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
    return <Field$
        key={crypto.randomUUID()}
        data_path$={currentRowPath.metadata_$}
        title$="role"
        read_only$={true}
        text_edit$={false}
    />
}

function configurationMetadataGroups$(configuration: Md_root) {
    const fieldsAutoGroup: MetadataAutoGroup = {
        md: attr_field,
        children: owner => {
            const standardNames = new Set<string>(
                standardAttributesFor(Object.getPrototypeOf(owner) as Md_root).map(rule => rule.name$),
            )
            return Object.values(owner.fields_$)
                .filter(field => !(field instanceof attr_standard) && (!standardNames.has(field.name$) || field.name$ === "posted$"))
        },
    }
    const valuesAutoGroup: MetadataAutoGroup = {
        md: values,
        children: owner => Object.values(owner.values_$),
    }
    const commandsAutoGroup: MetadataAutoGroup = {
        md: commands,
        children: owner => Object.values(owner.commands_$ ?? {}),
    }
    const triggerAutoGroup: MetadataAutoGroup = {
        md: md_trigger,
        children: owner => Object.values(configuration.children)
            .filter(type$ => type$.prototype instanceof md_trigger)
            .flatMap(type$ => Object.values(type$.values_$))
            .filter((value$): value$ is md_trigger => value$ instanceof md_trigger &&
                value$.predefined_name$.startsWith(`${owner.name}$`) &&
                value$.predefined_name$.slice(owner.name.length + 1, -1).indexOf("$") < 0),
    }
    const metadataGroups: readonly MetadataGroup[] = [
        {md: md_site, childAutoGroups: []},
        {md: md_subsystem, childAutoGroups: []},
        {md: md_command_group, childAutoGroups: []},
        {md: md_document_numerator, childAutoGroups: []},
        {md: md_command, childAutoGroups: []},
        {md: md_style, childAutoGroups: []},
        {md: md_template, childAutoGroups: []},
        {
            md: md_scalars, children: [
                {md: md_boolean, childAutoGroups: [md_form]},
                {md: md_number, childAutoGroups: [md_form]},
                {md: md_string, childAutoGroups: [md_form]},
                {md: md_temporal, childAutoGroups: [md_form]},
                {md: md_blob, childAutoGroups: [md_form]},
            ]
        },
        {
            md: md_union, children: [
                {md: md_ref_union, childAutoGroups: [md_form]},
                {md: md_memory_union, childAutoGroups: [md_form]},
                {md: md_scalar_ref_union, childAutoGroups: [md_form]},
            ]
        },
        {
            md: md_form,
            childAutoGroups: [md_memory_object, fieldsAutoGroup, commandsAutoGroup],
            attachedChildAutoGroups: [fieldsAutoGroup, commandsAutoGroup],
            fieldRoles: formFieldRoles,
        },
        {
            md: md_memory_object,
            childAutoGroups: [md_form, md_memory_object, fieldsAutoGroup],
            attachedChildAutoGroups: [fieldsAutoGroup],
            fieldRoles: memoryObjectFieldRoles,
        },
        {md: md_trigger, childAutoGroups: []},
        {md: md_api_service, children: [
            {md: md_api_operation, childAutoGroups: []},
            {md: md_api_resource, childAutoGroups: []},
        ]},
        {md: md_report, childAutoGroups: [md_template, md_form]},
        {md: md_catalog, childAutoGroups: [md_form, md_command, md_template, md_memory_object, triggerAutoGroup, fieldsAutoGroup, valuesAutoGroup], fieldRoles: persistentFieldRoles, standardAttributes: standardAttributesFor(md_catalog)},
        {md: md_document, childAutoGroups: [md_form, md_command, md_template, md_memory_object, triggerAutoGroup, fieldsAutoGroup], fieldRoles: persistentFieldRoles, standardAttributes: standardAttributesFor(md_document)},
        {md: md_enum, childAutoGroups: [md_form, md_command, md_template, md_memory_object, triggerAutoGroup, fieldsAutoGroup, valuesAutoGroup], fieldRoles: persistentFieldRoles, standardAttributes: standardAttributesFor(md_enum)},
        {
            md: md_characteristic_type_plan,
            childAutoGroups: [md_form, md_command, md_template, md_memory_object, triggerAutoGroup, fieldsAutoGroup, valuesAutoGroup],
            fieldRoles: persistentFieldRoles,
            standardAttributes: standardAttributesFor(md_characteristic_type_plan)
        },
        {md: md_exchange_plan, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup],
            fieldRoles: [attr_scalar, attr_ref, attr_ref_union, attr_scalar_ref_union, attr_table], standardAttributes: standardAttributesFor(md_exchange_plan)},
        {
            md: md_chart_of_accounts,
            childAutoGroups: [md_form, md_command, md_template, md_memory_object, triggerAutoGroup, fieldsAutoGroup, valuesAutoGroup],
            fieldRoles: persistentFieldRoles,
            standardAttributes: standardAttributesFor(md_chart_of_accounts)
        },
        {md: md_settings, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup, valuesAutoGroup], fieldRoles: memoryObjectFieldRoles},
        {md: md_info_register, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup], fieldRoles: registerFieldRoles, standardAttributes: standardAttributesFor(md_info_register)},
        {md: md_independent_info_register, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup], fieldRoles: [attr_scalar, attr_ref, attr_ref_union, attr_scalar_ref_union, attr_memory], standardAttributes: standardAttributesFor(md_independent_info_register)},
        {md: md_accumulation_register, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup], fieldRoles: registerFieldRoles, standardAttributes: standardAttributesFor(md_accumulation_register)},
        {md: md_turnover_register, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup], fieldRoles: registerFieldRoles, standardAttributes: standardAttributesFor(md_turnover_register)},
        {md: md_accounting_register, childAutoGroups: [md_form, md_memory_object, triggerAutoGroup, fieldsAutoGroup], fieldRoles: registerFieldRoles, standardAttributes: standardAttributesFor(md_accounting_register)},
    ]
    const configurationChildren$ = configuration.children as unknown as Md_root[]
    for (const md of Object.values(md_root.children)) {
        if ((md.folder_$ !== "sys" && !md.folder_$?.startsWith("sys/")) ||
            configurationChildren$.includes(md)) continue
        const group$ = findMetadataGroup(metadataGroups, Object.getPrototypeOf(md) as Md_root)
        if (group$ && !group$.children) configurationChildren$.push(md)
    }
    return metadataGroups
}

export function createConfigurationSaveState$(configuration: Md_root) {
    const form$ = dba_root_layout.adjust_value$()
    const addedStandardFields$: {readonly ownerName$: string, readonly fieldName$: string, readonly typeName$: string}[] = []
    fillMetadataTree(form$, configuration, configurationMetadataGroups$(configuration), addedStandardFields$)
    return {tree$: form$.metadata_tree$, addedStandardFields$}
}

export function createConfigurationSaveTree$(configuration: Md_root) {
    return createConfigurationSaveState$(configuration).tree$
}

export class dba_root_layout extends md_form {
    declare parameters$: { configuration: Md_root, source_authoring_allowed$: boolean, metadata_search$?: boolean } & Sys_ui_form_parameters
    declare metadata_tree$: RuntimeAttrTree<dba_metadata_row>
    declare sys_tree$: RuntimeAttrTree<dba_tree_row>
    declare sys_spec_tree$: RuntimeAttrTree<dba_sys_spec_row>
    declare first_start_run$: string
    declare first_start_phase$: string

    static render_form_$(form: FForm<Form>) {
        const {use$, useHooks$} = form
        const {Form$, createItems_$, createMaterializedItems_$, parameters$: {configuration}} = form
        function publicationSchema$() {
            const context$ = formApplicationContext$(form)
            if (!context$) throw new Error("Publication requires the registered configurator session")
            return context$.init$.configuration_schema
        }
        const sourceAuthoringAllowed$ = form.parameters$.source_authoring_allowed$ === true
        const canSave$ = import.meta.env?.TYPESER_CONFIG_IN_NODE_MODULES !== true
        const canSaveSources$ = canSave$ && sourceAuthoringAllowed$
        const saveHint$ = canSave$ ? undefined : "Saving is disabled for configurations installed in node_modules."
        if (!form.first_start_run$) {
            const run$ = new URL(location.href).searchParams.get("first_start")
            if (run$ && /^[a-f0-9-]{36}$/.test(run$)) { form.first_start_run$ = run$; form.first_start_phase$ = "pending" }
        }
        const groups$ = configurationMetadataGroups$(configuration)
        const metadataGroupTokens = new Set<Md_root>()
        const terminalBaseTypes = new Set<Md_root>()
        const generatedAutoGroupTokens = new Set<Md_root>()
        for (const rootGroup of groups$) {
            collectMetadataGroupTokens(rootGroup, metadataGroupTokens, terminalBaseTypes, generatedAutoGroupTokens)
        }
        metadataGroupTokens.add(attr_field)
        metadataGroupTokens.add(values)
        metadataGroupTokens.add(commands)
        metadataGroupTokens.add(standard)

        const {MetadataTree} = createMaterializedItems_$(sys_ui_f_tree_view<RuntimeAttrTree<dba_metadata_row>>)
        const metadataSearchEnabled$ = form.parameters$.metadata_search$ !== false
        let metadataSearchRevision$ = 0
        if (metadataSearchEnabled$) {
            MetadataTree.row_search_text$ = row$ => {
                const md$ = row$.md$
                const name$ = isMetadataClassToken(md$) ? md$.name : md$ instanceof attr_field ? md$.name$
                    : isPredefinedValue(md$) ? md$.predefined_name$ : metadataRowName(row$)
                return [metadataRowCaption$(md$, metadataGroupTokens), name$, (md$ as {description$?: string}).description$].join("\n")
            }
        }
        const {SysTree} = createMaterializedItems_$(sys_ui_f_tree_view<RuntimeAttrTree<dba_tree_row>>)
        const {SysSpecTree} = createMaterializedItems_$(sys_ui_f_tree_view<RuntimeAttrTree<dba_sys_spec_row>>)
        const {MetadataTreeCell$, SysName$, SysDescription$, SysSpecValue$} = createMaterializedItems_$(sys_ui_f_field)
        const metadataTreeCell$: RuntimeTreeCell<dba_metadata_row> =
            (use$, row$) => MetadataCell(use$, row$, metadataGroupTokens)
        const {MetadataProperties$} = createItems_$(MetadataProperties)
        const {SysSourceActions$} = createItems_$(SourceLink)
        const {DbaPages$} = createMaterializedItems_$(sys_ui_f_group_pages)
        const {MetadataPage$, SysPage$} = createMaterializedItems_$(sys_ui_f_group_page)
        const {MetadataMenu$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {
            AddMetadataButton$, AddGroupButton$, DeleteMetadataButton$, MoveUpButton$, MoveDownButton$,
            SaveToTsButton$, SaveSitesButton$, SaveToMdButton$, SaveToPgButton$, FirstPublicationButton$, RerenderAllButton$, TestInterfaceLockButton$,
        } = createMaterializedItems_$(sys_ui_f_button)

        const attachedTypesByOwner = fillMetadataTree(form, configuration, groups$)
        const sysClassesByRowId$ = fillSysTree(form)

        const navigationRef = {current: readNavigation(form)}
        MetadataTree.current_row$ = navigationRef.current.mdRow
        SysTree.current_row$ = navigationRef.current.sysRow
        DbaPages$.current_page$ = navigationRef.current.mode === "md" ? MetadataPage$ : SysPage$
        const initialSysClass$ = sysClassesByRowId$.get(navigationRef.current.sysRow.id)
        if (!initialSysClass$) throw new Error(`Missing initial system class`)
        fillSysSpecTree(form, initialSysClass$)
        const draggedMetadataRowRef = {current: undefined as Row<dba_metadata_row> | undefined}
        const metadataRowRenderCounts = new Map<Row<dba_metadata_row>, number>()

        const applyNavigation = (next: DbaNavigationState) => {
            navigationRef.current = next
            if (!sameRow(MetadataTree.current_row$, next.mdRow)) MetadataTree.current_row$ = next.mdRow
            if (SysTree.current_row$ !== next.sysRow) SysTree.current_row$ = next.sysRow
            if (SysSourceActions$.refresh$ !== next.sysRow.src_path$) SysSourceActions$.refresh$ = next.sysRow.src_path$
            const currentPage$ = next.mode === "md" ? MetadataPage$ : SysPage$
            if (DbaPages$.current_page$ !== currentPage$) DbaPages$.current_page$ = currentPage$
        }

        const navigate$ = (next$: DbaNavigationState, replace$: boolean) => {
            writeNavigation(next$, replace$)
            dispatchEvent(new PopStateEvent("popstate", {state: history.state}))
        }

        const openType$ = (target$: Md_root) => {
            const metadataRow$ = findMetadataRow(form.metadata_tree$, row$ => row$.md$ === target$)
            if (metadataRow$) {
                setTimeout(() => navigate$({...navigationRef.current, mode: "md", mdRow: metadataRow$}, false))
                return
            }
            const bySuperRow$ = [...form.sys_tree$]
                .find(row$ => sysClassesByRowId$.get(row$.id) === by_super)
            const sysRow$ = bySuperRow$ &&
                findSysClassRow(bySuperRow$.children, sysClassesByRowId$, target$)
            if (!sysRow$) throw new Error(`Missing configurator tree row for type ${target$.name}`)
            setTimeout(() => navigate$({...navigationRef.current, mode: "sys", sysRow: sysRow$}, false))
        }

        useHooks$(() => {
            useEffect(() => {
                if (sourceAuthoringAllowed$ && form.first_start_phase$ === "pending") {
                    form.first_start_phase$ = "scheduled"
                    void FirstPublicationButton$.activate_button_$().catch(error$ => {
                        form.first_start_phase$ = error$ instanceof ConfigurationSaveError$ ? error$.publication_outcome$ : "reconcile_required"
                    })
                }
                const initialNavigation$ = readNavigation(form, navigationRef.current)
                writeNavigation(initialNavigation$, true)
                applyNavigation(initialNavigation$)
                const onPopState = () => applyNavigation(readNavigation(form, navigationRef.current))
                addEventListener("popstate", onPopState)
                return () => removeEventListener("popstate", onPopState)
            }, [])
        })

        use$(MetadataTree.path$.current_data$!)(mdRow => {
            if (mdRow) {
                const selected$ = canonicalMetadataRow(mdRow)
                const context$ = metadataRowPolicy(selected$, terminalBaseTypes, generatedAutoGroupTokens)
                AddMetadataButton$.enabled$ = !isSettingsValueRow$(selected$) && !!(fieldsGroupRow(selected$) || valuesGroupRow(selected$) || commandsGroupRow(selected$) || context$.baseRow)
                AddGroupButton$.enabled$ = !!context$.baseRow && context$.baseRow.md$ !== md_site && context$.baseRow.md$ !== md_command_group && context$.baseRow.md$ !== md_document_numerator
                DeleteMetadataButton$.enabled$ = context$.editable && !isRequiredStandardAttributeRow(selected$) && !isSettingsValueRow$(selected$)
            }
            if (mdRow && sameRow(mdRow, MetadataTree.current_row$) && !sameRow(mdRow, navigationRef.current.mdRow)) {
                navigate$({...navigationRef.current, mdRow}, false)
            }
        })

        use$(form.path_$.metadata_tree$.firstRow!.changed$)(changed$ => {
            SaveToPgButton$.enabled$ = canSave$ && !changed$
            SaveSitesButton$.enabled$ = canSaveSources$ && !changed$
        })

        use$(SysTree.path$.current_data$!)(sysRow => {
            if (sysRow && sysRow === SysTree.current_row$) {
                const classToken$ = sysClassesByRowId$.get(sysRow.id)
                if (!classToken$) throw new Error(`Missing system class for row ${sysRow.id}`)
                fillSysSpecTree(form, classToken$)
                SysSpecTree.refresh_request$ = String(form.sys_spec_tree$.rVer)
            }
            if (sysRow && sysRow === SysTree.current_row$ && sysRow !== navigationRef.current.sysRow) {
                navigate$({...navigationRef.current, sysRow}, false)
            }
        })

        const navigation = navigationRef.current

        const selectMetadataRow = (row: Row<dba_metadata_row>, replace: boolean, rowsChanged = false) => {
            navigate$({...navigationRef.current, mdRow: row}, replace)
            if (rowsChanged) {
                MetadataTree.current_row$ = row
                MetadataTree.refresh_request$ = String(form.metadata_tree$.rVer)
            }
        }

        const canonicalMetadataRow = (row: Row<dba_metadata_row>) => row.rootRows.getById(row.id) ?? row

        const configurationTriggerOwner$ = () => {
            let triggerOwner$ = Object.values(configuration.children)
                .find(type$ => type$.prototype instanceof md_trigger)
            if (!triggerOwner$) {
                triggerOwner$ = createDynamicMetadataClass(md_trigger, "trigger", configuration)
                projectConfiguratorChild(configuration, triggerOwner$)
            }
            if (!(triggerOwner$.prototype instanceof md_trigger)) {
                throw new Error(`Invalid configuration trigger class`)
            }
            return triggerOwner$
        }

        const addTriggerValue$ = (
            triggerGroupRow$: Row<dba_metadata_row>,
            source$: Md_root | undefined,
            localName$: string,
            description$: string,
            triggerType$: sys_trigger_type,
        ) => {
            const normalizedLocalName$ = localName$.endsWith("$") ? localName$ : `${localName$}$`
            const predefinedName$ = source$ ? `${source$.name}$${normalizedLocalName$}` : normalizedLocalName$
            const value$ = configurationTriggerOwner$().adjust_value$({
                predefined_name$: predefinedName$,
                code$: 0,
                description$,
                trigger_type$: triggerType$,
                event_source$: source$ ? [source$] : [],
                handler$: "",
            }) as md_trigger
            return addMetadataRow(triggerGroupRow$.children, value$, true)
        }

        const newValueContainers$ = new Set<Md_root>()
        const addMetadata = (asGroup: boolean) => {
            const usedRow = navigationRef.current.mdRow
            const selectedRow = canonicalMetadataRow(usedRow)
            if (selectedRow.md$ === md_command_group || selectedRow.md$ instanceof md_command_group ||
                selectedRow.md$ === md_document_numerator || selectedRow.md$ instanceof md_document_numerator) {
                if (asGroup) return
                const root$ = isMetadataClassToken(selectedRow.md$) ? selectedRow : selectedRow.parentRow!
                const numerator$ = root$.md$ === md_document_numerator
                const base$ = numerator$ ? md_document_numerator : md_command_group
                const stem$ = numerator$ ? "document_numerator" : "command_group"
                const types$ = Object.values(configuration.children)
                let owner$ = !isMetadataClassToken(selectedRow.md$) ? selectedRow.md$.metadata_$ :
                    types$.find(type$ => Object.getPrototypeOf(type$) === base$)
                if (!owner$) {
                    let name$ = stem$ + "s"
                    for (let i$ = 2; types$.some(type$ => (type$.name$ || type$.name) === name$); i$++) name$ = stem$ + "s" + i$
                    owner$ = createDynamicMetadataClass(base$, name$, configuration)
                    projectConfiguratorChild(configuration, owner$)
                    newValueContainers$.add(owner$)
                }
                const name$ = nextMetadataName(root$, stem$)
                const value$ = (owner$ as typeof md_command_group | typeof md_document_numerator).adjust_value$({
                    predefined_name$: name$ + "$", description$: metadataDescription(name$),
                    ...(numerator$ ? {code$: 0, code_type$: sys_integer} : {category$: sys_command_group_category.navigation$}),
                })
                const added$ = addMetadataRow(root$.children, value$, true)
                markChangedUpward(root$)
                selectMetadataRow(added$, false, true)
                return
            }
            if (selectedRow.md$ === md_api_service || selectedRow.md$ === md_api_operation || selectedRow.md$ === md_api_resource ||
                selectedRow.md$ instanceof md_api_service || selectedRow.md$ instanceof md_api_operation || selectedRow.md$ instanceof md_api_resource) {
                if (asGroup) return
                const groupRow$ = isMetadataClassToken(selectedRow.md$) ? selectedRow : selectedRow.parentRow!
                const base$ = groupRow$.md$
                if (base$ !== md_api_service && base$ !== md_api_operation && base$ !== md_api_resource) throw new Error("Missing API metadata group")
                let owner$ = Object.values(configuration.children).find(type$ => Object.getPrototypeOf(type$) === base$)
                if (!owner$) {
                    owner$ = createDynamicMetadataClass(base$, base$ === md_api_service ? "api_services" : base$ === md_api_operation ? "api_operations" : "api_resources", configuration)
                    projectConfiguratorChild(configuration, owner$)
                }
                const value$ = owner$.adjust_value$() as md_api_service | md_api_operation | md_api_resource
                const service$ = groupRow$.parentRow?.md$
                if (value$ instanceof md_api_operation || value$ instanceof md_api_resource) {
                    if (!(service$ instanceof md_api_service)) throw new Error("API member requires its owning service")
                    value$.service$ = service$
                }
                const rootGroup$ = findMetadataRow(form.metadata_tree$, row$ => row$.md$ === md_api_service)
                if (!rootGroup$) throw new Error("Missing API services group")
                value$.predefined_name$ = `${nextMetadataName(rootGroup$, base$ === md_api_service ? "service" : base$ === md_api_operation ? "operation" : "resource")}$`
                value$.description$ = displayMetadataName(value$.predefined_name$)
                const newRow$ = addMetadataRow(groupRow$.children, value$, true)
                if (value$ instanceof md_api_service) {
                    addMetadataRow(newRow$.children, md_api_operation)
                    addMetadataRow(newRow$.children, md_api_resource)
                }
                markChangedUpward(newRow$.parentRow)
                selectMetadataRow(newRow$, false, true)
                return
            }
            if (usedRow.md$ === md_trigger || usedRow.md$ instanceof md_trigger) {
                if (asGroup) return
                let triggerGroupRow = usedRow.md$ === md_trigger ? usedRow : usedRow.parentRow
                while (triggerGroupRow && triggerGroupRow.md$ !== md_trigger) triggerGroupRow = triggerGroupRow.parentRow
                if (!triggerGroupRow) throw new Error(`Missing trigger group row`)
                const rootTriggerRow = findMetadataRow(form.metadata_tree$, candidate$ =>
                    candidate$.md$ === md_trigger && candidate$.parentRow?.md$ === configuration,
                )
                if (!rootTriggerRow) throw new Error(`Missing root trigger group`)
                const sourceCandidate$ = triggerGroupRow.parentRow?.md$
                const source$ = triggerGroupRow !== rootTriggerRow && sourceCandidate$ && isMetadataClassToken(sourceCandidate$)
                    ? sourceCandidate$
                    : undefined
                const localName$ = `${nextMetadataName(triggerGroupRow, "trigger")}$`
                const newRow$ = addTriggerValue$(
                    triggerGroupRow,
                    source$,
                    localName$,
                    displayMetadataName(localName$),
                    sys_trigger_type.before_write$,
                )
                markChangedUpward(newRow$.parentRow)
                selectMetadataRow(newRow$, false, true)
                return
            }
            if (selectedRow.md$ === md_site || selectedRow.md$ instanceof md_site) {
                if (asGroup) return
                const siteOwner = selectedRow.md$ instanceof md_site
                    ? selectedRow.md$.metadata_$
                    : Object.values(configuration.children).find(md => Object.getPrototypeOf(md) === md_site)
                if (!siteOwner || Object.getPrototypeOf(siteOwner) !== md_site) {
                    throw new Error(`Missing configuration site class`)
                }
                const baseRow = selectedRow.md$ === md_site
                    ? selectedRow
                    : metadataRowPolicy(selectedRow, terminalBaseTypes, generatedAutoGroupTokens).baseRow!
                let maxRef$ = 0
                for (const value$ of (siteOwner as typeof md_persistent).instances_$.values()) {
                    const compact$ = compactPredefinedRef$((value$ as Ref<md_persistent>).ref_guid_$)
                    if (compact$ !== null) maxRef$ = Math.max(maxRef$, compact$)
                }
                if (maxRef$ >= MAX_PREDEFINED_REF$) {
                    throw new Error(`Predefined reference range is exhausted: ${siteOwner.name}`)
                }
                const value$ = (siteOwner as typeof md_persistent).getRef$(maxRef$ + 1)
                const target$ = refTarget$(value$) as md_site
                target$.predefined_name$ = `${nextMetadataName(baseRow, "site")}$`
                const newRow = addMetadataRow(baseRow.children, value$, true)
                markChangedUpward(newRow.parentRow)
                selectMetadataRow(newRow, false, true)
                return
            }
            if (selectedRow.md$ === md_subsystem || selectedRow.md$ instanceof md_subsystem) {
                const subsystemOwner = selectedRow.md$ instanceof md_subsystem
                    ? selectedRow.md$.metadata_$
                    : Object.values(configuration.children).filter(md => Object.getPrototypeOf(md) === md_subsystem)[0]
                if (!subsystemOwner || Object.getPrototypeOf(subsystemOwner) !== md_subsystem) {
                    throw new Error(`Missing configuration subsystem class`)
                }
                const baseRow = selectedRow.md$ === md_subsystem
                    ? selectedRow
                    : metadataRowPolicy(selectedRow, terminalBaseTypes, generatedAutoGroupTokens).baseRow!
                const targetRow = selectedRow.md$ === md_subsystem
                    ? selectedRow
                    : asGroup ? selectedRow : selectedRow.parentRow!
                const value = subsystemOwner.adjust_value$() as md_subsystem
                value.predefined_name$ = `${nextMetadataName(baseRow, "subsystem")}$`
                if (selectedRow.md$ instanceof md_subsystem) {
                    const parent$ = asGroup
                        ? selectedRow.md$
                        : selectedRow.parentRow?.md$ instanceof md_subsystem
                            ? selectedRow.parentRow.md$
                            : undefined
                    if (parent$) value.parent$ = parent$
                }
                const newRow = addMetadataRow(targetRow.children, value, true)
                markChangedUpward(newRow.parentRow)
                selectMetadataRow(newRow, false, true)
                return
            }
            const fieldGroup = fieldsGroupRow(selectedRow)
            if (!asGroup && fieldGroup) {
                const owner = fieldGroup.parentRow?.md$
                if (!owner || !isMetadataClassToken(owner)) return
                const ownerGroup = findMetadataGroup(groups$, Object.getPrototypeOf(owner) as Md_root)
                const fieldRoles = ownerGroup?.fieldRoles?.filter(role => role !== attr_standard)
                if (!fieldRoles?.length) throw new Error(`Missing available field roles for ${owner.name}`)
                void add_new_field.open_$({
                    owner$: form,
                    configuration$: configuration,
                    field_owner$: owner,
                    field_roles$: fieldRoles,
                    title$: `Add field: ${owner.name$}`,
                    window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                    view_mode$: ui_enum_form_view_mode.floating$,
                }).then(result => {
                    if (!(result instanceof attr_field)) return
                        ;
                    (result as { name$: string }).name$ = nextFieldName(fieldGroup)
                    projectConfiguratorInstanceField(owner, result)
                    const newRow = addMetadataRow(fieldGroup.children, result, true)
                    markChangedUpward(newRow.parentRow)
                    selectMetadataRow(newRow, false, true)
                })
                return
            }
            const valueGroup = valuesGroupRow(selectedRow)
            if (!asGroup && valueGroup) {
                if (isSettingsValueRow$(selectedRow)) return
                const owner = valueGroup.parentRow?.md$
                if (!owner || !isMetadataClassToken(owner)) return
                if (!(owner.prototype instanceof md_persistent)) {
                    throw new Error(`Only persistent metadata can create configurable values: ${owner.name}`)
                }
                let maxRef$ = 0
                for (const value$ of (owner as typeof md_persistent).instances_$.values()) {
                    const compact$ = compactPredefinedRef$((value$ as Ref<md_persistent>).ref_guid_$)
                    if (compact$ !== null) maxRef$ = Math.max(maxRef$, compact$)
                }
                if (maxRef$ >= MAX_PREDEFINED_REF$) {
                    throw new Error(`Predefined reference range is exhausted: ${owner.name}`)
                }
                const value$ = (owner as typeof md_persistent).getRef$(maxRef$ + 1)
                if (!(value$ instanceof Ref)) throw new Error(`Persistent configurator value must be a Ref: ${owner.name}`)
                const target$ = refTarget$(value$) as md_catalog | md_enum | md_characteristic_type_plan | md_chart_of_accounts
                target$.predefined_name$ = nextValueName(valueGroup)
                const newRow = addMetadataRow(valueGroup.children, value$, true)
                if (owner === md_enum || owner.prototype instanceof md_enum) owner.invalidate_type_default_width_$()
                markChangedUpward(newRow.parentRow)
                selectMetadataRow(newRow, false, true)
                return
            }
            const commandGroup = commandsGroupRow(selectedRow)
            if (!asGroup && commandGroup) {
                const owner = commandGroup.parentRow?.md$
                if (!owner || !isMetadataClassToken(owner) ||
                    !(owner === md_form || owner.prototype instanceof md_form)) {
                    throw new Error(`Only forms can create configurable commands`)
                }
                if (!owner.commands_$) throw new Error(`Missing commands map for ${owner.name}`)
                const name$ = nextCommandName(commandGroup)
                const command$ = sys_ui_form_command.adjust_value$({title$: displayMetadataName(name$)})
                ;(owner.commands_$ as Record<string, sys_ui_form_command>)[name$] = command$
                const newRow = addMetadataRow(commandGroup.children, command$, true)
                markChangedUpward(newRow.parentRow)
                selectMetadataRow(newRow, false, true)
                return
            }
            const context = metadataRowPolicy(
                selectedRow,
                terminalBaseTypes,
                generatedAutoGroupTokens,
            )
            if (!context.baseRow || !context.containerRow || !isMetadataClassToken(context.baseRow.md$)) return
            const baseType = context.baseRow.md$
            const baseGroup = findMetadataGroup(groups$, baseType)
            if (!baseGroup || baseGroup.children) throw new Error(`Missing terminal metadata group for ${baseType.name}`)
            const prefix = asGroup ? "folder" : baseType.name.replace(/^md_/, "")
            const name = nextMetadataName(context.baseRow, prefix)
            let newRow: Row<dba_metadata_row>
            if (asGroup) {
                newRow = addMetadataRow(context.containerRow.children, folder.adjust_value$({name$: name}) as folder)
            } else {
                const attachedOwnerCandidate = context.baseRow.parentRow?.md$
                const attachedOwner = (baseType === md_form || baseType === md_memory_object || baseType === md_command || baseType === md_template) &&
                attachedOwnerCandidate !== configuration &&
                attachedOwnerCandidate &&
                isMetadataClassToken(attachedOwnerCandidate)
                    ? attachedOwnerCandidate
                    : undefined
                const newType = createDynamicMetadataClass(
                    baseType,
                    attachedOwner ? `${attachedOwner.name}$${name}` : name,
                    attachedOwner ?? configuration,
                )
                if (attachedOwner) {
                    (newType as { name$: string }).name$ = name
                    setConfiguratorClassOwner(newType, attachedOwner)
                }
                projectConfiguratorChild(attachedOwner && (baseType === md_command || baseType === md_template) ? attachedOwner : configuration, newType)
                newRow = addMetadataElement(
                    context.containerRow.children,
                    newType,
                    attachedOwner
                        ? baseGroup.attachedChildAutoGroups ?? baseGroup.childAutoGroups
                        : baseGroup.childAutoGroups,
                    baseGroup.standardAttributes,
                    attachedTypesByOwner,
                    groups$,
                    true,
                )
                const triggerGroupRow$ = [...newRow.children].find(row$ => row$.md$ === md_trigger)
                if (triggerGroupRow$) {
                    addTriggerValue$(
                        triggerGroupRow$,
                        newType,
                        "select$",
                        "",
                        sys_trigger_type.rls_select_permissive$,
                    )
                }
            }
            markChangedUpward(newRow.parentRow)
            selectMetadataRow(newRow, false, true)
        }

        const isAutoGroupRow = (row: Row<dba_metadata_row>) =>
            isMetadataClassToken(row.md$) && generatedAutoGroupTokens.has(row.md$)

        const isConfigurationChildRow = (row: Row<dba_metadata_row>): row is Row<dba_metadata_row> & { md$: Md_root } =>
            isMetadataClassToken(row.md$) && row.md$ !== configuration && !metadataGroupTokens.has(row.md$)

        const fieldOwner = (row: Row<dba_metadata_row>): Md_root => {
            const owner = fieldGroupRow(row)?.parentRow?.md$
            if (!owner || !isMetadataClassToken(owner)) throw new Error(`Missing field owner for ${row.md$}`)
            return owner
        }

        const standardAttributeRuleForRow = (row: Row<dba_metadata_row>) => {
            return standardAttributeRuleForMetadataRow(row)
        }

        const isRequiredStandardAttributeRow = (row: Row<dba_metadata_row>) =>
            standardAttributeRuleForRow(row)?.optional === false

        const syncFieldGroup = (sourceGroup: Row<dba_metadata_row>) => {
            const ownerRow = sourceGroup.parentRow
            const owner = ownerRow?.md$
            if (!owner || !isMetadataClassToken(owner)) throw new Error(`Missing field group owner`)
            const groups = [...ownerRow.children]
                .filter(row => row.md$ === standard || row.md$ === attr_field)
            const fields = groups.flatMap(group => [...group.children])
                .filter(row => row.md$ instanceof attr_field &&
                    !row.marked_deleted$ &&
                    (owner.fields_$ as Record<string, attr_field>)[row.md$.name$] === row.md$)
                .map(row => row.md$ as attr_field)
            syncConfiguratorInstanceFields(owner, fields)
        }

        const setRowMarkedDeleted = (
            row: Row<dba_metadata_row>,
            marked: boolean,
            allowRequiredStandard = false,
        ) => {
            if (isAutoGroupRow(row)) return
            if (marked && !allowRequiredStandard && isRequiredStandardAttributeRow(row)) return
            if (row.marked_deleted$ === marked) return
            row.marked_deleted$ = marked
            markChangedUpward(row.parentRow)
            const metadataValue$ = metadataValueRow(row)
            if (metadataValue$ instanceof Ref) {
                const ref$ = metadataValue$ as unknown as Ref<md_persistent>
                const valueType$ = refTarget$(ref$).metadata_$ as typeof md_persistent
                const instances$ = valueType$.instances_$ as unknown as Map<string, Ref<md_persistent>>
                marked ? instances$.delete(ref$.ref_guid_$) : instances$.set(ref$.ref_guid_$, ref$)
                if (valueType$ === md_enum || valueType$.prototype instanceof md_enum) valueType$.invalidate_type_default_width_$()
            }
            if (row.md$ instanceof attr_field) {
                setConfiguratorInstanceFieldActive(fieldOwner(row), row.md$, !marked)
                syncFieldGroup(fieldGroupRow(row)!)
            }
            if (isConfigurationChildRow(row)) setConfiguratorChildActive(configuration, row.md$, !marked)
        }

        const accountingHost$: AccountingDesignHost$ = {
            get available$() {
                return [...form.metadata_tree$.iterate(true)].flatMap(row$ =>
                    !row$.marked_deleted$ && isMetadataClassToken(row$.md$) &&
                    row$.md$.parent_$ === configuration ? [row$.md$] : [])
            },
            create$<T extends Md_root>(base$: T, name$: string, members$?: readonly Md_root[], owner$?: Md_root): T {
                const group$ = findMetadataGroup(groups$, base$)
                const target$ = findMetadataRow(form.metadata_tree$, r$ =>
                    r$.md$ === base$ && (!owner$ || r$.parentRow?.md$ === owner$))
                if (!group$ || group$.children || !target$) throw new Error("Missing metadata group " + base$.name)
                const existing$ = new Set(owner$ ? [...target$.children].flatMap(r$ =>
                    isMetadataClassToken(r$.md$) ? [r$.md$.name$] : []) : this.available$.map(t$ => t$.name$ || t$.name))
                const stem$ = name$
                for (let i$ = 2; existing$.has(name$); i$++) name$ = stem$ + "_" + i$
                const type$ = createDynamicMetadataClass(base$, owner$ ? owner$.name + "$" + name$ : name$, owner$ ?? configuration) as T
                if (owner$) {
                    Object.assign(type$, {name$})
                    setConfiguratorClassOwner(type$, owner$)
                }
                Object.assign(type$, {description$: metadataDescription(name$)})
                if (members$) projectConfiguratorUnionTypes(type$, members$)
                projectConfiguratorChild(configuration, type$)
                const row$ = addMetadataElement(target$.children, type$,
                    owner$ ? group$.attachedChildAutoGroups ?? group$.childAutoGroups : group$.childAutoGroups,
                    group$.standardAttributes, attachedTypesByOwner, groups$, true)
                const triggers$ = [...row$.children].find(child$ => child$.md$ === md_trigger)
                if (triggers$) addTriggerValue$(triggers$, type$, "select$", "", sys_trigger_type.rls_select_permissive$)
                markChangedUpward(target$)
                return type$
            },
            prepare$(owner$, key$, role$, type$, original$) {
                const row$ = findMetadataRow(form.metadata_tree$, item$ => item$.md$ === owner$ && !item$.marked_deleted$)
                const group$ = row$ && [...row$.children].find(item$ => item$.md$ === attr_field)
                if (!group$) throw new Error("Missing field group for " + owner$.name)
                const found$ = [...group$.children].find(item$ => original$ ? item$.md$ === original$ :
                    item$.md$ instanceof attr_field && item$.md$.name$ === key$)
                const existing$ = found$?.md$
                if (original$ && (!found$ || found$.marked_deleted$)) throw new Error("Missing field " + original$.name$)
                if (reservedStandardAttributeName(owner$, key$)) throw new Error("Reserved field " + key$)
                if (existing$ && (!(existing$ instanceof attr_field) || existing$.metadata_$ !== role$ ||
                    existing$.value_type$ !== type$)) throw new Error(owner$.name + "." + key$ + " has an incompatible role or type")
                if (original$ && found$ && original$.name$ !== key$) {
                    if (metadataFieldNameConflict$(found$, owner$, key$) || storedFieldLocations$(found$, owner$, key$).length)
                        throw new Error("Duplicate field " + key$)
                    const before$ = original$.name$
                    return () => {
                        original$.name$ = key$
                        applyMetadataFieldRename$(found$, owner$, original$, before$)
                        markChangedUpward(found$)
                        return original$
                    }
                }
                return () => this.field$(owner$, key$, role$, type$)
            },
            field$(owner$, name$, role$, type$) {
                const row$ = findMetadataRow(form.metadata_tree$, r$ => r$.md$ === owner$ && !r$.marked_deleted$)
                const group$ = row$ && [...row$.children].find(r$ => r$.md$ === (role$ === attr_standard ? standard : attr_field))
                if (!group$) throw new Error("Missing field group for " + owner$.name)
                const old$ = [...group$.children].find(r$ => r$.md$ instanceof attr_field && r$.md$.name$ === name$)
                const field$ = old$?.md$ ?? role$.adjust_value$({name$, description$: metadataDescription(name$)})
                if (!(field$ instanceof attr_field) || field$.metadata_$ !== role$ || !old$ && role$ === attr_standard)
                    throw new Error(owner$.name + "." + name$ + " has an incompatible field role")
                if (old$ && role$ !== attr_standard && field$.value_type$ !== type$)
                    throw new Error(owner$.name + "." + name$ + " has a different value type. Change it in Fields first.")
                if (!old$ || field$.value_type$ !== type$) {
                    const stored$ = (field$ as attr_field & { [STORE_PATH]: {value_type$: Md_root} })[STORE_PATH]
                    stored$.value_type$ = type$
                    if (old$ && !old$.marked_deleted$) refreshConfiguratorInstanceFieldDescriptor(owner$, field$)
                }
                if (old$) {
                    setRowMarkedDeleted(old$, false)
                    markChangedUpward(old$)
                } else {
                    projectConfiguratorInstanceField(owner$, field$)
                    addMetadataRow(group$.children, field$, true)
                    markChangedUpward(group$)
                }
                return field$
            },
            disable$(owner$, name$) {
                const row$ = findMetadataRow(form.metadata_tree$, r$ => r$.md$ === owner$)
                const field$ = row$ && [...row$.children].flatMap(r$ => [...r$.children])
                    .find(r$ => r$.md$ instanceof attr_field && r$.md$.name$ === name$)
                if (field$) setRowMarkedDeleted(field$, true)
            },
        }

        const physicallyDeleteMetadata = (row: Row<dba_metadata_row>): boolean => {
            for (const child of [...row.children]) physicallyDeleteMetadata(child)
            const metadataValue$ = metadataValueRow(row)
            if (metadataValue$ instanceof Ref) {
                const ref$ = metadataValue$ as unknown as Ref<md_persistent>
                const valueType$ = refTarget$(ref$).metadata_$ as typeof md_persistent
                ;(valueType$.instances_$ as unknown as Map<string, Ref<md_persistent>>).delete(ref$.ref_guid_$)
                if (valueType$ === md_enum || valueType$.prototype instanceof md_enum) valueType$.invalidate_type_default_width_$()
            }
            const metadataCommand$ = metadataCommandRow(row)
            if (metadataCommand$) {
                const owner$ = row.parentRow?.parentRow?.md$
                if (!owner$ || !isMetadataClassToken(owner$) || !owner$.commands_$) {
                    throw new Error(`Missing command owner`)
                }
                const name$ = commandName(owner$, metadataCommand$)
                if ((owner$.commands_$ as Record<string, sys_ui_form_command>)[name$] !== metadataCommand$) {
                    throw new Error(`Command projection changed: ${owner$.name}.${name$}`)
                }
                delete (owner$.commands_$ as Record<string, sys_ui_form_command>)[name$]
            }
            if (row.md$ instanceof attr_field) {
                const group = fieldGroupRow(row)
                const owner = fieldOwner(row)
                // Deleted descriptors are excluded from toJSON, but a physically removed field
                // must not leave own slots that a later same-name field could read with another type.
                for (const {store$: store$} of storedFieldLocations$(row, owner, row.md$.name$)) {
                    delete store$[row.md$.name$]
                }
                const projected = (owner.fields_$ as Record<string, attr_field>)[row.md$.name$] === row.md$
                if (projected) {
                    if (!row.is_new$ && !group?.parentRow?.is_new$) {
                        throw new Error(`Cannot physically delete committed field ${row.md$.name$}`)
                    }
                    discardConfiguratorInstanceField(owner, row.md$)
                }
            }
            if (isConfigurationChildRow(row)) {
                if (!row.is_new$) throw new Error(`Cannot physically delete committed type ${row.md$.name}`)
                discardConfiguratorChild(configuration, row.md$)
            }
            const draftOwner$ = row.md$ instanceof md_command_group || row.md$ instanceof md_document_numerator ? row.md$.metadata_$ : undefined
            if (draftOwner$ && newValueContainers$.has(draftOwner$) &&
                ![...row.parentRow!.children].some(other$ => other$.id !== row.id && (other$.md$ instanceof md_command_group || other$.md$ instanceof md_document_numerator) && other$.md$.metadata_$ === draftOwner$)) {
                discardConfiguratorChild(configuration, draftOwner$)
                newValueContainers$.delete(draftOwner$)
            }
            markChangedUpward(row.parentRow)
            return !!row.delete()
        }

        const markMetadataDeleted = (row: Row<dba_metadata_row>, recursive = false): boolean => {
            for (const child of [...row.children]) {
                if (child.is_new$) physicallyDeleteMetadata(child)
                else markMetadataDeleted(child, true)
            }
            if (row.md$ instanceof folder && row.children.isEmpty()) return physicallyDeleteMetadata(row)
            setRowMarkedDeleted(row, true, recursive)
            return false
        }

        const restoreMetadata = (row: Row<dba_metadata_row>, restoringClass = isConfigurationChildRow(row)) => {
            setRowMarkedDeleted(row, false)
            for (const child of row.children) {
                if (restoringClass && child.md$ === standard) {
                    for (const standardRow of child.children) {
                        if (isRequiredStandardAttributeRow(standardRow)) setRowMarkedDeleted(standardRow, false)
                    }
                    continue
                }
                restoreMetadata(child, isConfigurationChildRow(child))
            }
        }

        const restoreMetadataAncestors = (row: Row<dba_metadata_row> | undefined) => {
            while (row) {
                setRowMarkedDeleted(row, false)
                row = row.parentRow
            }
        }

        const deleteEmptyFolderAncestors = (row: Row<dba_metadata_row> | undefined) => {
            while (row?.md$ instanceof folder && row.children.isEmpty()) {
                const parent = row.parentRow
                physicallyDeleteMetadata(row)
                row = parent
            }
        }

        const deleteMetadata = () => {
            const row = canonicalMetadataRow(navigationRef.current.mdRow)
            if (isSettingsValueRow$(row)) return
            if (!metadataRowPolicy(row, terminalBaseTypes, generatedAutoGroupTokens).editable) return
            const rootRows = row.rootRows
            const originalParent = row.parentRow
            const fallbackIds: number[] = []
            let fallbackParent = row.parentRow
            while (fallbackParent) {
                fallbackIds.push(fallbackParent.id)
                fallbackParent = fallbackParent.parentRow
            }
            if (row.nextRow) fallbackIds.push(row.nextRow.id)
            if (row.prevRow) fallbackIds.push(row.prevRow.id)
            if (row.marked_deleted$) {
                restoreMetadata(row)
                restoreMetadataAncestors(row.parentRow)
                selectMetadataRow(row, true, true)
                return
            }
            if (isMetadataClassToken(row.md$)) {
                const users$ = [...form.metadata_tree$.iterate(true)].filter(candidate$ =>
                    !candidate$.marked_deleted$ && candidate$.exchange_content$?.entries$.some(e$ => e$.type$ === row.md$))
                if (users$.length) {
                    const names$ = users$.map(r$ => metadataRowName(r$)).join(", ")
                    void doQueryBox$(`Remove ${metadataRowName(row)} from Content in ${names$} to stop registering changes. Keep its agreed fields and aliases for the current contract, even after closing a channel. Before deleting or changing that type, finish outstanding messages, close the channels and agree on a new contract ID on both sides through a_exchange_configure.`,
                        ui_enum_question_dialog_mode.ok$, 0, undefined, "Type used in exchange plans", undefined, {owner$: form})
                    return
                }
            }
            const physicallyDeleted = row.is_new$ || row.md$ instanceof folder && row.children.isEmpty()
                ? physicallyDeleteMetadata(row)
                : markMetadataDeleted(row)
            if (physicallyDeleted) {
                deleteEmptyFolderAncestors(originalParent)
                const nextRow = fallbackIds.map(id => rootRows.getById(id)).find(Boolean)
                if (!nextRow) return
                selectMetadataRow(nextRow, true, true)
            } else {
                selectMetadataRow(row, true, true)
            }
        }

        const moveMetadata = (shift: number) => {
            const row = canonicalMetadataRow(navigationRef.current.mdRow)
            const policy = metadataRowPolicy(row, terminalBaseTypes, generatedAutoGroupTokens)
            if (!policy.movable) return
            const moved = row.move(shift)
            if (!moved) return
            if (!row.is_new$) markChangedUpward(row)
            if (row.md$ instanceof attr_field) syncFieldGroup(fieldGroupRow(row)!)
            markChangedUpward(row.parentRow)
            selectMetadataRow(row, true, true)
        }

        const metadataRowContains = (parent: Row<dba_metadata_row>, row: Row<dba_metadata_row>) => {
            let current = row.parentRow
            while (current) {
                if (current === parent) return true
                current = current.parentRow
            }
            return false
        }

        const metadataTrProps = (use$: <T extends any[]>(...p: T) => T, row$: Row<dba_metadata_row>) => {
            const [usedRow, markedDeleted, isNew, changed] = use$(
                row$,
                row$.marked_deleted$,
                row$.is_new$,
                row$.changed$,
            )
            const row = canonicalMetadataRow(usedRow)
            const policy = metadataRowPolicy(row, terminalBaseTypes, generatedAutoGroupTokens)
            const canDrop = (movedRow: Row<dba_metadata_row> | undefined): movedRow is Row<dba_metadata_row> => {
                if (!movedRow || movedRow === row || metadataRowContains(movedRow, row) ||
                    !policy.baseRow ||
                    metadataRowPolicy(movedRow, terminalBaseTypes, generatedAutoGroupTokens).baseRow !== policy.baseRow) return false
                if (!(movedRow.md$ instanceof md_subsystem)) return true
                return row.md$ === md_subsystem ||
                    row.md$ instanceof md_subsystem && row.md$.metadata_$ === movedRow.md$.metadata_$
            }
            const renderCount = (metadataRowRenderCounts.get(row) ?? 0) + 1
            metadataRowRenderCounts.set(row, renderCount)
            return {
                title: `renderCount: ${renderCount}`,
                "data-marked-deleted": markedDeleted ? "" : undefined,
                "data-is-new": isNew ? "" : undefined,
                "data-changed": changed && !markedDeleted ? "" : undefined,
                draggable: policy.editable,
                onDragStart: (event: DragEvent<HTMLTableRowElement>) => {
                    if (!policy.editable) return
                    draggedMetadataRowRef.current = row
                    event.dataTransfer.effectAllowed = "move"
                    event.dataTransfer.setData("text/plain", metadataRowNameValue(row))
                },
                onDragEnd: () => {
                    draggedMetadataRowRef.current = undefined
                },
                onDragOver: (event: DragEvent<HTMLTableRowElement>) => {
                    const movedRow = draggedMetadataRowRef.current
                    if (!canDrop(movedRow)) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = "move"
                },
                onDrop: (event: DragEvent<HTMLTableRowElement>) => {
                    const movedRow = draggedMetadataRowRef.current
                    draggedMetadataRowRef.current = undefined
                    if (!canDrop(movedRow)) return
                    event.preventDefault()
                    event.stopPropagation()
                    const oldParent = movedRow.parentRow

                    if (movedRow.md$ instanceof md_subsystem) {
                        if (row.md$ !== md_subsystem && !(row.md$ instanceof md_subsystem)) {
                            throw new Error(`Invalid subsystem drop target`)
                        }
                        movedRow.parentRow = row
                    } else if (row === policy.baseRow || !isMetadataClassToken(row.md$) && row.md$ instanceof folder) {
                        movedRow.parentRow = row
                    } else if (movedRow.parentRow === row.parentRow) {
                        movedRow.move(row.getIndex() - movedRow.getIndex())
                    } else if (row.parentRow) {
                        movedRow.parentRow = row.parentRow
                        movedRow.move(row.getIndex() - movedRow.getIndex())
                    }
                    if (movedRow.md$ instanceof md_subsystem) {
                        const subsystem$ = movedRow.md$
                        const parent$ = movedRow.parentRow?.md$
                        if (parent$ === md_subsystem) {
                            subsystem$.parent$ = md_subsystem.empty_value_$ as md_subsystem
                        } else if (parent$ instanceof md_subsystem) {
                            if (parent$.metadata_$ !== subsystem$.metadata_$) {
                                throw new Error(`Subsystem parent belongs to another class`)
                            }
                            subsystem$.parent$ = parent$
                        } else {
                            throw new Error(`Missing subsystem parent row`)
                        }
                        const storedParent$ = (subsystem$ as any)[STORE_PATH].parent$
                        const expectedParent$ = parent$ instanceof md_subsystem ? parent$ : undefined
                        if (storedParent$ !== expectedParent$) throw new Error(`Subsystem parent projection mismatch`)
                        if (!movedRow.is_new$ && !Object.values(subsystem$.metadata_$.values_$).includes(subsystem$)) {
                            throw new Error(`Moved subsystem is missing from values_$`)
                        }
                    }
                    if (!movedRow.is_new$) markChangedUpward(movedRow)
                    if (movedRow.md$ instanceof attr_field) syncFieldGroup(fieldGroupRow(movedRow)!)
                    markChangedUpward(oldParent)
                    markChangedUpward(movedRow.parentRow)
                    if (!movedRow.marked_deleted$) restoreMetadataAncestors(movedRow.parentRow)
                    selectMetadataRow(movedRow, false, true)
                },
            }
        }

        const selectedMetadataRow = canonicalMetadataRow(navigation.mdRow)
        const selectedFieldsGroup = fieldsGroupRow(selectedMetadataRow)
        const selectedValuesGroup = valuesGroupRow(selectedMetadataRow)
        const selectedCommandsGroup = commandsGroupRow(selectedMetadataRow)
        const addContext = metadataRowPolicy(
            selectedMetadataRow,
            terminalBaseTypes,
            generatedAutoGroupTokens,
        )
        const addMetadataDisabled = isSettingsValueRow$(selectedMetadataRow) || !selectedFieldsGroup && !selectedValuesGroup && !selectedCommandsGroup && !addContext.baseRow
        const addGroupDisabled = !addContext.baseRow || addContext.baseRow.md$ === md_site || addContext.baseRow.md$ === md_command_group || addContext.baseRow.md$ === md_document_numerator
        const deleteMetadataDisabled = !addContext.editable || isRequiredStandardAttributeRow(selectedMetadataRow) || isSettingsValueRow$(selectedMetadataRow)
        return <Form$ on_before_close$={event$ => {
            if (!event$.exit$) event$.cancel$ = true
        }}>
            <DbaPages$ horizontal_stretch$ vertical_stretch$ onTabActivated$={event$ => {
                event$.standard_processing$ = false
                navigate$({...navigationRef.current, mode: event$.activePage$ === SysPage$ ? "sys" : "md"}, false)
            }}>
                <MetadataPage$ class_name$={styles.metadataPage} title$="Metadata">
                    <MetadataTree read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={`${styles.pagePanelBase} ${styles.metadataTreePanel}`} title$="Metadata" data_path$={form.metadata_tree$} initial_tree_view_level$={1} tr_props$={metadataTrProps} horizontal_stretch$>
                        <MetadataMenu$ auto_fill$={false} class_name$={metadataSearchEnabled$ ? styles.metadataSearchMenu : undefined}>
                            {metadataSearchEnabled$ && <FormAddon name$="MetadataSearch$" title$="Search metadata"
                                owner$={MetadataTree} type$={ui_enum_form_item_addition_type.search_string_representation$}/>}
                            <AddMetadataButton$ enabled$={!addMetadataDisabled} command$={sys_ui_form_command.adjust_value$({action$: () => addMetadata(false)})} title$="Add"
                                                picture$={sys_ui_picture.adjust_value$({icon$: addIcon})}/>
                            <AddGroupButton$ enabled$={!addGroupDisabled} command$={sys_ui_form_command.adjust_value$({action$: () => addMetadata(true)})} title$="Add Group"
                                             picture$={sys_ui_picture.adjust_value$({icon$: addGroupIcon})}/>
                            <DeleteMetadataButton$ enabled$={!deleteMetadataDisabled} command$={sys_ui_form_command.adjust_value$({action$: deleteMetadata})} title$="Delete"
                                                   picture$={sys_ui_picture.adjust_value$({icon$: delIcon})}/>
                            <FormDiv class_name$={styles.metadataMenuSpacer1}/>
                            <MoveUpButton$ command$={sys_ui_form_command.adjust_value$({action$: () => moveMetadata(-1)})} title$="Move Up" picture$={sys_ui_picture.adjust_value$({icon$: moveUpIcon})}/>
                            <MoveDownButton$ command$={sys_ui_form_command.adjust_value$({action$: () => moveMetadata(1)})} title$="Move Down" picture$={sys_ui_picture.adjust_value$({icon$: moveDownIcon})}/>
                            <FormDiv class_name$={styles.metadataMenuSpacer2}/>
                            <SaveToTsButton$ enabled$={canSaveSources$} tooltip$={saveHint$} command$={sys_ui_form_command.adjust_value$({
                                action$: () => void (async () => {
                                    try {
                                        const result$ = await saveConfigurationToTs(
                                            configuration,
                                            form.metadata_tree$,
                                            (row$, owner$) => metadataFieldSaveError$(configuration, row$, owner$),
                                        )
                                        await doQueryBox$(
                                            `Saved ${result$.written} source files. The configurator will reload now.`,
                                            ui_enum_question_dialog_mode.ok$,
                                            0,
                                            undefined,
                                            "Save to TS completed",
                                        )
                                        await result$.complete$()
                                    } catch (error$) {
                                        await doQueryBox$(
                                            error$ instanceof Error ? error$.message : String(error$),
                                            ui_enum_question_dialog_mode.ok$,
                                            0,
                                            undefined,
                                            "Save to TS failed",
                                        )
                                    }
                                })()
                            })} title$="Save to TS" picture$={sys_ui_picture.adjust_value$({icon$: saveToTsIcon})}/>
                            <SaveSitesButton$
                                enabled$={canSaveSources$ && !!form.metadata_tree$.firstRow && !form.metadata_tree$.firstRow.changed$}
                                tooltip$={saveHint$}
                                command$={sys_ui_form_command.adjust_value$({
                                    action$: () => void (async () => {
                                        try {
                                            const result$ = await saveSitesToTs(
                                                configuration,
                                                form.metadata_tree$,
                                            )
                                            await doQueryBox$(
                                                result$.files.length
                                                    ? `Removed ${result$.removed_files} files from site forms directories.\n` +
                                                        `Generated forms restored from canonical sources; other removed files are not backed up.\n\n` +
                                                        `Site files recreated:\n${result$.files.join("\n")}`
                                                    : "No non-admin sites to save",
                                                ui_enum_question_dialog_mode.ok$,
                                                0,
                                                undefined,
                                                "Save Sites",
                                            )
                                        } catch (error$) {
                                            await doQueryBox$(
                                                error$ instanceof Error ? error$.message : String(error$),
                                                ui_enum_question_dialog_mode.ok$,
                                                0,
                                                undefined,
                                                "Save Sites failed",
                                            )
                                        }
                                    })(),
                                })}
                                title$="Save Sites"
                                picture$={sys_ui_picture.adjust_value$({icon$: saveSitesIcon})}
                            />
                            <SaveToMdButton$
                                enabled$={!!form.metadata_tree$.firstRow && !form.metadata_tree$.firstRow.changed$}
                                only_in_all_actions$
                                command$={sys_ui_form_command.adjust_value$({
                                    action$: () => void (async () => {
                                        try {
                                            const rootRow$ = form.metadata_tree$.firstRow
                                            if (!rootRow$) throw new Error("Metadata tree root is missing")
                                            if (rootRow$.changed$) {
                                                throw new Error("Save to TS and reload the clean configuration before Save to MD")
                                            }
                                            const result$ = saveConfigurationToMarkdown$(
                                                configuration,
                                                form.metadata_tree$,
                                                metadataGroupTokens,
                                            )
                                            await doQueryBox$(
                                                `Configuration report saved as ${result$.fileName$}`,
                                                ui_enum_question_dialog_mode.ok$,
                                                0,
                                                undefined,
                                                "Save to MD",
                                            )
                                        } catch (error$) {
                                            await doQueryBox$(
                                                error$ instanceof Error ? error$.message : String(error$),
                                                ui_enum_question_dialog_mode.ok$,
                                                0,
                                                undefined,
                                                "Save to MD failed",
                                            )
                                        }
                                    })(),
                                })}
                                title$="Save to MD"
                            />
                            <FirstPublicationButton$
                                visible$={!!form.first_start_run$}
                                title$="First publication"
                                enabled$={sourceAuthoringAllowed$ && ["pending", "scheduled"].includes(form.first_start_phase$) && !!form.metadata_tree$.firstRow && !form.metadata_tree$.firstRow.changed$}
                                command$={sys_ui_form_command.adjust_value$({action$: async () => {
                                    if (!["pending", "scheduled"].includes(form.first_start_phase$)) return
                                    form.first_start_phase$ = "claiming"
                                    try {
                                        if (!sourceAuthoringAllowed$ || !form.metadata_tree$.firstRow || form.metadata_tree$.firstRow.changed$) throw new ConfigurationSaveError$("First publication requires the clean source configuration", "not_started")
                                        const result$ = await firstStartPublication$(configuration, publicationSchema$(), form.first_start_run$, form.metadata_tree$,
                                            (row$,owner$)=>metadataFieldSaveError$(configuration,row$,owner$),firstStartNavigation$(new URL(location.href))?.checkpoint$)
                                        if (result$.phase$==="reload_required") {
                                            form.first_start_phase$="reloading"
                                            const url$=new URL(location.href)
                                            url$.searchParams.set("first_start",form.first_start_run$)
                                            url$.searchParams.set("first_start_after",result$.checkpoint$)
                                            history.replaceState(null,"",url$.href)
                                            location.reload()
                                            return
                                        }
                                        form.first_start_phase$ = result$.code$
                                        await doQueryBox$("First publication: " + form.first_start_phase$, ui_enum_question_dialog_mode.ok$, 0, undefined, "First publication")
                                    } catch (error$) {
                                        form.first_start_phase$ = error$ instanceof ConfigurationSaveError$ ? error$.publication_outcome$ : "reconcile_required"
                                        await doQueryBox$((error$ instanceof Error ? error$.message : String(error$)) + "\nOutcome: " + form.first_start_phase$ + ". Automatic repeat is disabled.", ui_enum_question_dialog_mode.ok$, 0, undefined, "First publication")
                                    }
                                }})}
                            />
                            <SaveToPgButton$
                                enabled$={canSave$ && !!form.metadata_tree$.firstRow && !form.metadata_tree$.firstRow.changed$}
                                tooltip$={saveHint$}
                                command$={sys_ui_form_command.adjust_value$({
                                    action$: () => void (async () => {
                                        try {
                                            const rootRow$ = form.metadata_tree$.firstRow
                                            if (!rootRow$) throw new Error("Metadata tree root is missing")
                                            if (rootRow$.changed$) {
                                                throw new Error("Save to TS and reload the clean configuration before Save to PG")
                                            }
                                            const result$ = await saveConfigurationToPg(configuration, publicationSchema$())
                                            const synchronizedViews$ = result$.synchronized_dynamic_views ?? 0
                                            const warnings$ = result$.publication_outcome?.startsWith("committed_")
                                                ? result$.msg?.filter(message$ => message$.startsWith("w:")).join("\n") : ""
                                            await doQueryBox$(
                                                (synchronizedViews$
                                                    ? `Configuration saved to PostgreSQL. Dynamic View fields synchronized to TS: ${synchronizedViews$}. Reload the configurator.`
                                                    : "Configuration saved to PostgreSQL") + (warnings$ ? "\n\n" + warnings$ : ""),
                                                ui_enum_question_dialog_mode.ok$,
                                                0,
                                                undefined,
                                                warnings$ ? "Save to PG completed with warnings" : "Save to PG",
                                            )
                                        } catch (error$) {
                                            await doQueryBox$(
                                                error$ instanceof Error ? error$.message : String(error$),
                                                ui_enum_question_dialog_mode.ok$,
                                                0,
                                                undefined,
                                                "Save to PG failed",
                                            )
                                        }
                                    })()
                                })}
                                title$="Save to PG"
                                picture$={sys_ui_picture.adjust_value$({icon$: saveToPgIcon})}
                            />
                            <RerenderAllButton$ title$="Rerender All" picture$={sys_ui_picture.adjust_value$({icon$: rerenderAllIcon})} command$={sys_ui_form_command.adjust_value$({action$: invalidateUI})}/>
                        </MetadataMenu$>

                        <MetadataTreeCell$ title$="Configuration" custom_table_cell$={metadataTreeCell$}/>
                    </MetadataTree>
                    <FormDiv class_name$={`${styles.pagePanelBase} ${styles.metadataPropertiesPanel}`}>
                        <MetadataProperties$
                            accountingHost$={accountingHost$}
                            dataRow$={MetadataTree.path$.current_data$!}
                            metadataGroupTokens={metadataGroupTokens}
                            onClassNameChange$={() => {
                                if (metadataSearchEnabled$) MetadataTree.refresh_request$ = `metadata-${++metadataSearchRevision$}`
                                writeNavigation({...navigationRef.current, mdRow: MetadataTree.current_row$!}, true)
                            }}
                            onTypeOpening$={openType$}
                            onMetadataRowOpening$={target$ => setTimeout(() => navigate$({
                                ...navigationRef.current,
                                mode: "md",
                                mdRow: target$,
                            }, false))}
                        />
                    </FormDiv>
                </MetadataPage$>
                <SysPage$ class_name$={styles.sysPage} title$="Sys">
                    <SysTree read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={`${styles.pagePanelBase} ${styles.sysTreePanel}`} title$="Sys" data_path$={form.sys_tree$}>
                        <SysName$ title$="Name" data_path$={SysTree.rowPath_$.name$}/>
                        <SysDescription$ title$="Description" data_path$={SysTree.rowPath_$.description$}/>
                    </SysTree>
                    <FormDiv class_name$={`${styles.pagePanelBase} ${styles.sysSpecPanel}`}>
                        <SysSourceActions$ dataPath$={SysTree.path$.current_data$!.src_path$}/>
                        <SysSpecTree read_only$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$}
                            title$="Spec"
                            data_path$={form.sys_spec_tree$}
                            refresh_request$={String(form.sys_spec_tree$.rVer)}
                            initial_tree_view_level$={1}
                        >
                            <SysSpecValue$ title$="Value" data_path$={SysSpecTree.rowPath_$.value$}/>
                        </SysSpecTree>
                    </FormDiv>
                </SysPage$>
            </DbaPages$>
        </Form$>
    }

    static spec_$: any = {
        staticFieldValues$: () => ({description$: "DBA"} as const satisfies SpecStatic<Form>),
        instanceFields$: () => ({
            metadata_tree$: {role: attr_tree, type: dba_metadata_row},
            sys_tree$: {role: attr_tree, type: dba_tree_row},
            sys_spec_tree$: {role: attr_tree, type: dba_sys_spec_row},
            first_start_run$: {role: attr_scalar, type: sys_string},
            first_start_phase$: {role: attr_scalar, type: sys_string},
        } as const satisfies SpecFields<Form>),
        children$: () => ([
            add_new_field,
            test_lock_whole_interface,
            dba_metadata_row,
            dba_tree_row,
            dba_sys_spec_row,
            by_super,
            folder,
            values,
            commands,
            standard
        ] satisfies SpecChildren<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
