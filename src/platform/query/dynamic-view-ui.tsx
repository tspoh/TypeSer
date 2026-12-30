import {expandUnionMemberTypes$} from "src/platform/metadata/reference-family"
import {locked$ as listSettingLocked$, openListOptions$, replaceListGroupingFields$, restoreProtectedListFilters$, sys_ui_list_options} from "./list-options"
import {getReferenceChoices$} from "src/platform/runtime/reference-choice-runtime"
import {hasReferenceObjectForm$, resolvePersistentObjectForm$, resolveChoiceForm$, effectiveChoiceFoldersAndItems$, hierarchyChoiceWire$, objectIsFolder$} from "src/platform/metadata/hierarchy"
import {ui_enum_folders_and_items} from "src/platform/metadata/metadata"
import {shareableFormUrl$} from "src/platform/runtime/app-system-menu"
import {findReferencesForm$} from "src/platform/ui/form/reference-tools"
import {isRecorderRegister$, recorderDocumentMembers$} from "src/platform/metadata/recorder-register"
import type {Sys_ui_default_list_parameters} from "src/platform/ui/form/system-forms"
import {writeObjectStatus$, copyPersistentDraft$, createGroupSupported$, objectMarked$, postingField$, setCreationParent$, standardObjectType$} from "src/platform/runtime/persistent-standard-commands"
import {requireFilledForPosting$} from "src/platform/runtime/required-fields"
import {confirmObjectAction$, persistentEditorParameters$, standardObjectCommand$, withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import {standardRowPictureIndex$, standardPictureFields$} from "src/platform/ui/tree/standard-row-picture"
import {tableCellText$} from "src/platform/ui/tree/table-cell-text"
import {prepareViewTextSettings$, decodeViewTextResult$} from "src/platform/query/dynamic-view-text"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction"
import {compileDynamicViewAppearance$, type DynamicViewAppearance$} from "src/platform/query/dynamic-view-appearance"
import type {OptionsChanges$} from "./list-options-model"
import {decodeFormRow$, type FormRowInput$, type FormRowKey$} from "src/platform/ui/form/form-row-runtime"
import {allowsAction$, capabilitiesFor$, permittedCommands$, requireAction$, TypeCapability, typeAllows$} from "src/platform/runtime/live-capabilities"
import {bulkObjectCommands$} from "src/platform/query/dynamic-view-bulk-commands"
import {commandRequirement$, configurationCommandGroups$, formCommandContext$, formCommands$} from "src/platform/runtime/configuration-commands"
import {commandCategory$, commandMode$, commandTypes$, metadataIs$} from "src/platform/metadata/configuration-commands"
import {sys_command_group_category, sys_command_parameter_usage_mode} from "src/platform/metadata/metadata"
import {invalidateUI} from "src/platform/runtime/globals"
import refreshIcon from "@iconify-icons/mdi/refresh"
import {Icon} from "@iconify/react/offline"
import addIcon from "@iconify-icons/mdi/plus"
import minusIcon from "@iconify-icons/mdi/minus"
import editIcon from "@iconify-icons/mdi/pencil-outline"
import viewIcon from "@iconify-icons/mdi/eye-outline"
import deleteIcon from "@iconify-icons/mdi/delete-outline"
import markForDeletionIcon from "@iconify-icons/mdi/delete-clock"
import restoreMarkedIcon from "@iconify-icons/mdi/delete-restore"
import {type KeyboardEvent, type ReactElement, useLayoutEffect, useState} from "react"
import {searchFieldTypes$, type DynamicSearchController$, type DynamicSearchField$} from "src/platform/ui/search/search-contract"
import {parseSearchValue$, searchTypeFamily$, searchValueText$} from "src/platform/ui/search/search-value"
import {DynamicSearchEditor$} from "src/platform/ui/search/DynamicSearchAddition"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import {BlobPicture$} from "src/platform/ui/field/FieldPicture"
import blobStyles from "src/platform/styles/blob-picture.module.css"
import tableStyles from "src/platform/styles/table.module.css"
import {isAutoObjectFieldVisible$} from "src/platform/ui/form/auto-object-field-policy"
import type {MdModelClassSpec, SpecFields, SpecStatic, U} from "src/platform/types/types"
import type {DollarKey} from "src/platform/core/constants"
import {keyNames$} from "src/platform/core/key-names"
import {PROXY_PATH, STORE_PATH} from "src/platform/core/constants"
import {fetchAny, fetchPost, valuesIncludingInherited} from "src/platform/core/helpers"
import {isSubtype$} from "src/platform/core/utils"
import {
    isRef$,
    getRef$,
    strictPersistentGuidForType$,
    type Ref,
} from "src/platform/runtime/impl-ref"
import {metadataResolutionRoot$, metadataTypeByCode$, metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {
    md_accumulation_register,
    md_catalog,
    md_characteristic_type_plan,
    md_enum,
    md_metadata,
    sys_event_log_entry,
    attr_memory,
    attr_ref,
    attr_standard,
    attr_collection,
    attr_collection_list,
    attr_scalar_ref_union,
    attr_unknown,
    attr_scalar,
    attr_event,
    attr_table,
    attr_tree,
    attr_type,
    attr_type_list,
    md_boolean,
    md_number,
    md_memory_object,
    md_object,
    md_root,
    md_string,
    md_temporal,
    md_union,
    sys_bool_null,
    sys_bool,
    sys_any_scalar_ref_union,
    sys_characteristic_definition_ref,
    sys_ui_characteristic_value_draft,
    md_document,
    md_independent_info_register,
    type Md_form,
    type Md_object,
    type Md_persistent,
    type Md_root,
    md_persistent,
    sys_register_boundary,
    sys_register_document_position,
    sys_accounting_boundary,
    sys_accounting_position,
    registerType,
    metadataFieldId$,
} from "src/platform/metadata/metadata"
import {choicePathResolved$, type EffectiveChoiceParameter$} from "src/platform/runtime/choice-parameters"
import {metadataPathToJSON$} from "src/platform/metadata/impl-attr"
import {applyPreparedReferencePresentations$, prepareReferencePresentations$} from "src/platform/runtime/reference-presentation-runtime"
import {materializeServerFieldValue$, materializeServerRoleValue$} from "src/platform/runtime/server-value-runtime"
import {ui_enum_form_item_title_location, ui_enum_item_horizontal_location, ui_enum_update_on_data_change, ui_enum_current_row_use, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_question_dialog_mode, ui_enum_dialog_return_code, ui_enum_form_item_addition_type, ui_enum_search_on_input, ui_enum_search_control_location, ui_enum_search_string_location, ui_enum_view_status_location, ui_enum_table_representation, ui_enum_usual_group_behavior} from "src/platform/ui/model/ui-enums"
import {sys_ui_addon, sys_ui_f_item, sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_columns, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_tree_view, sys_ui_form_command, sys_ui_picture} from "src/platform/ui/model/ui-items"
import {Tree, type Row, type TreeDataPathRuntimeRow} from "src/platform/metadata/impl-tree"
import {MaterializedTreeJSX} from "src/platform/ui/tree/tree"
import type {TreeWindowController$} from "src/platform/ui/tree/tree-window-contract"
import {doQueryBox$, sys_ui_default_list} from "src/platform/ui/form/system-forms"
import {
    autoDynamicViewGuid$,
    md_dynamic_view,
    q_dynamic_list_key_type,
    q_dynamic_view_effective_mode,
    q_dynamic_view_api_req,
    q_dynamic_view_api_res,
    customQueryParameterWire$,
    q_view_text_command,
    q_view_text_outcome,
    q_view_text_result,
    q_search,
    q_search_condition,
    q_search_method,
    q_search_ui_state,
    q_window_request,
    q_window_result,
    q_window_mode,
    type Q_dynamic_view_api_data_row,
    type Q_dynamic_view_api_branch_request,
    type Q_dynamic_view_api_ref,
} from "src/platform/query/dynamic-view"
import {qFieldKey$, qFieldPathIds$, qFieldQueryPath$, assertDynamicViewSettings$, dynamicViewFieldOrderable$, dynamicViewSourceParent$, effectiveDynamicViewGrouping$, effectiveDynamicViewMode$, effectiveDynamicViewSelection$, projectDynamicViewSettings$, type DynamicViewEffectiveField$} from "src/platform/query/dynamic-view-settings-context"
import {notifyChanged$, type DataChange$} from "src/platform/runtime/data-change-notification"
import {independentRegisterKeyFromDynamicView$, type InformationRegisterRecordManager$} from "src/platform/runtime/independent-info-register-runtime"
import {q_comparison, q_conditional_appearance, q_settings_item_view_mode, q_available_field, q_field, q_filter, type q_filter$items, q_filter_item, q_group_field, q_order, q_order_item, q_parameter_value, q_register_turnover_periodicity, q_setting_structure_item_collection, q_settings, q_sort_direction} from "src/platform/query/query-metadata"
import type {BrowserListGroupingState$, BrowserListQueryOverride$} from "src/platform/ui/form/form-browser-settings"
import type {Sys_ui_operation_message} from "src/platform/ui/contracts/types-ui-events"
import {decodeOperationMessages$, operationErrorMessages$, operationResponseError$} from "src/platform/runtime/operation-messages"
import {dynamicViewDetailIdentity$, dynamicViewGroupScopeIdentity$, dynamicViewSourceScopeIdentity$, type DynamicViewBranchValue$, type DynamicViewGroupKeyPart$} from
    "src/platform/query/dynamic-view-branch-index"
import {DynamicViewBranchTree$} from "src/platform/query/dynamic-view-branch-tree"
import {decodeDynamicViewBranchFocus$, decodeDynamicViewBranchWindow$, decodeDynamicViewExpansion$} from "src/platform/query/dynamic-view-branch-wire"

export type dynamic_view_stub_row = {
    ref$?: Ref<md_persistent>;
    group_caption$?: string;
    default_picture_$?: number;
    [field$: DollarKey]: unknown;
}

type DynamicViewManager$ = {
    route_for_$?: (type$: Md_root) => string
    copy_system_link_$?: () => Promise<void>
    form_class_$: {standard_forms_$?: {sys_ui_memory_object_properties?: Md_form}}
    run_long_operation_$<Result$>(operation$: () => Promise<Result$>): Promise<Result$>
}

type CharacteristicListScope$ = {readonly type$: typeof md_catalog; readonly title$: string; readonly matches$: readonly (attr_ref | attr_standard)[]}

type DynamicViewLoadState$ = "idle" | "loading" | "ready" | "error"

function dynamicViewFilterFields$(item$: q_filter_item) {
    const right$ = item$[STORE_PATH].right_value$?.[STORE_PATH] as {field$?: q_field} | undefined
    return right$?.field$ ? [item$.left_value$, right$.field$] : [item$.left_value$]
}

function persistentObjectForm$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    mainTable$: Md_persistent,
    object$?: md_persistent,
) {
    const manager$ = item$.form$.layout_states_$.manager$ as DynamicViewManager$ | undefined
    if (!manager$) throw new Error("Dynamic View application manager is unavailable")
    const form$ = resolvePersistentObjectForm$(mainTable$, object$, manager$.form_class_$.standard_forms_$)
    if (!form$) throw new Error(`Object form is unavailable: ${mainTable$.name$}`)
    return {form$, manager$}
}

function openPersistentObjectForm$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    mainTable$: Md_persistent,
    main$?: md_persistent,
) {
    const object$ = main$ ?? mainTable$.create_new_$()
    if (!main$) item$.on_create_object$?.(object$)
    const {form$, manager$} = persistentObjectForm$(item$, mainTable$, object$)
    const parameters$ = persistentEditorParameters$(object$, item$.form$)
    const ownsRow$ = item$.form$.main_field_$ === item$ && item$.data_path$.main_table$ === mainTable$
    return form$.open_$({
        ...parameters$,
        read_only$: item$.object_forms_read_only_$,
        ...(ownsRow$
            ? {row_object_item_$: item$} : {}),
        before_accept$: async (value$, acceptedForm$, options$) => {
            if (!(value$ instanceof md_persistent)) throw new Error("Persistent object form returned an invalid value")
            const newObject$ = value$.ref$ === mainTable$.empty_value_$
            const writeResult$ = await manager$.run_long_operation_$(() => parameters$.before_accept$(value$, acceptedForm$, options$))
            if (newObject$ && isRef$(value$.ref$)) item$.notify_writing_new_$(value$.ref$)
            return writeResult$
        },
    }).then(saved$ => {
        // Positioning/warnings belong to the originating list after successful OK,
        // outside the manager's write lock and the object's already closed lifetime.
        if (saved$ instanceof md_persistent && isRef$(saved$.ref$) &&
            !item$.form$.lifetime_signal_$.aborted && ownsRow$ &&
            item$.update_on_data_change$ !== ui_enum_update_on_data_change.dont_update$)
            item$.form$.request_row_$({row$: saved$.ref$}, true)
        return saved$
    })
}

function persistentObjectCommands$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    mainTable$: Md_persistent,
    readOnly$: boolean,
    row$ = item$.current_data$ as unknown as dynamic_view_stub_row | undefined,
) {
    const command$ = standardObjectCommand$
    const selected$ = () => (item$.current_data$ as unknown as dynamic_view_stub_row | undefined)?.ref$
    const ref$ = row$?.ref$
    const manager$ = () => persistentObjectForm$(item$, mainTable$).manager$
    const current$ = () => !item$.form$.lifetime_signal_$.aborted && selected$() === ref$
    const run$ = (title$: string, action$: () => Promise<unknown>) => () => withObjectCommandErrors$(item$.form$, action$, title$)
    const requireWritable$ = (mask$: TypeCapability, object$?: md_persistent, useSelection$ = true) => {
        if (item$.object_forms_read_only_$) throw new Error("This list is read only.")
        requireAction$(item$.form$, {type$: mainTable$.code$, mask$, object$,
            refs$: useSelection$ && isRef$(ref$) ? [ref$.ref_guid_$] : undefined})
    }
    const withRow$ = (title$: string, mask$: TypeCapability, action$: (object$: md_persistent) => Promise<unknown>) => run$(title$, async () => {
        if (!isRef$(ref$) || !current$()) return
        const object$ = await manager$().run_long_operation_$(() => ref$.get_object_$())
        if (!current$()) return
        if (!object$) throw new Error("This record is no longer available.")
        requireWritable$(mask$, object$)
        return action$(object$)
    })
    const create$ = (group$: boolean) => run$(group$ ? "Create group" : "Create", async () => {
        const draft$ = mainTable$.create_new_$(group$)
        if (isRef$(ref$) && createGroupSupported$(mainTable$) &&
            effectiveDynamicViewMode$(item$.data_path$, item$.representation$) === q_dynamic_view_effective_mode.source_tree$) {
            const parent$ = await manager$().run_long_operation_$(() => ref$.get_object_$())
            if (!parent$ || !current$()) return
            setCreationParent$(draft$, parent$)
        }
        item$.on_create_object$?.(draft$)
        if (item$.form$.lifetime_signal_$.aborted) return
        requireWritable$(TypeCapability.create, undefined, false)
        void openPersistentObjectForm$(item$, mainTable$, draft$)
    })
    const add$ = command$("Create", create$(false), "Insert")
    add$.picture$ = sys_ui_picture.adjust_value$({icon$: addIcon})
    const show$ = capabilitiesFor$(item$.form$)?.showUnavailable$(mainTable$.code$)
    const viewOnly$ = readOnly$ || !allowsAction$(item$.form$, {type$: mainTable$.code$, mask$: TypeCapability.edit,
        refs$: isRef$(ref$) ? [ref$.ref_guid_$] : undefined})
    const edit$ = command$(viewOnly$ ? "View" : "Edit", () => item$.open_current_row_$(), "F2")
    edit$.picture$ = sys_ui_picture.adjust_value$({icon$: viewOnly$ ? viewIcon : editIcon})
    edit$.current_row_use$ = ui_enum_current_row_use.use$
    const commands$: Record<string, sys_ui_form_command> = {}
    const isDocument$ = mainTable$.prototype instanceof md_document
    const plan$ = mainTable$.prototype instanceof md_characteristic_type_plan
    if ((!readOnly$ || show$) && item$.change_row_set$ !== false) {
        commands$[isDocument$ ? keyNames$.add_document$ : plan$ ? keyNames$.add_characteristic_definition$ : keyNames$.add_catalog$] = add$
        if (createGroupSupported$(mainTable$)) commands$.create_group$ = command$("Create group", create$(true), "Ctrl+F9")
    }
    if (!isRef$(ref$)) return commands$
    if (show$ && viewOnly$) {
        const denied$ = command$("Edit", undefined)
        denied$.picture$ = sys_ui_picture.adjust_value$({icon$: editIcon})
        denied$.current_row_use$ = ui_enum_current_row_use.use$
        commands$[isDocument$ ? keyNames$.edit_document$ : plan$ ? keyNames$.edit_characteristic_definition$ : keyNames$.edit_catalog$] = denied$
    }
    commands$[viewOnly$ ? keyNames$.view_object$ : isDocument$ ? keyNames$.edit_document$ : plan$ ? keyNames$.edit_characteristic_definition$ : keyNames$.edit_catalog$] = edit$
    if (readOnly$ && !show$) return commands$
    if (item$.change_row_set$ !== false) {
        commands$.copy_object$ = command$("Copy", withRow$("Copy", TypeCapability.create, async object$ => {
            const draft$ = await copyPersistentDraft$(object$)
            if (!current$()) return
            requireWritable$(TypeCapability.create, object$)
            void openPersistentObjectForm$(item$, mainTable$, draft$)
        }), "F9", true)
        if (mainTable$.fields_$.is_deleted$ instanceof attr_standard) {
            const rowMarked$ = !!row$?.[keyNames$.is_deleted$]
            const markTitle$ = rowMarked$ ? "Unmark for deletion" : "Mark for deletion"
            commands$.toggle_deletion_mark$ = command$(markTitle$, withRow$(markTitle$, TypeCapability.mark, async object$ => {
                const marked$ = objectMarked$(object$)
                const title$ = marked$ ? "Unmark for deletion" : "Mark for deletion"
                if (!await confirmObjectAction$(item$.form$, title$ + ' “' + String(object$) + '”?', title$) || !current$()) return
                requireWritable$(TypeCapability.mark, object$)
                return manager$().run_long_operation_$(() => writeObjectStatus$(object$, marked$ ? "unmark" : "mark"))
            }), "Delete", true)
            commands$.toggle_deletion_mark$.picture$ = sys_ui_picture.adjust_value$({icon$: rowMarked$ ? restoreMarkedIcon : markForDeletionIcon})
        }
        if (!row$?.[keyNames$.predefined_name$]) {
            const title$ = "Delete permanently"
            commands$.delete_object$ = command$(title$, withRow$(title$, TypeCapability.delete, async object$ => {
                if (Reflect.get(object$, keyNames$.predefined_name$)) throw new Error("Predefined records cannot be deleted.")
                if (!await confirmObjectAction$(item$.form$, 'Permanently delete “' + String(object$) + '”?', title$) || !current$()) return
                requireWritable$(TypeCapability.delete, object$)
                return manager$().run_long_operation_$(() => object$.delete_$())
            }), "Shift+Delete", true)
        }
    }
    const posting$ = postingField$(mainTable$)
    if (posting$) {
        const post$ = (value$: boolean) => withRow$(value$ ? "Post" : "Cancel posting", value$ ? TypeCapability.post : TypeCapability.unpost, async object$ => {
            if (value$) requireFilledForPosting$(object$)
            return manager$().run_long_operation_$(() => writeObjectStatus$(object$, value$ ? "post" : "unpost"))
        })
        commands$.post_object$ = command$("Post", row$?.[keyNames$.is_deleted$] ? undefined : post$(true), undefined, true)
        commands$.cancel_posting$ = command$("Cancel posting", row$ && Reflect.get(row$, posting$.name$) === false ? undefined : post$(false), undefined, true)
    }
    for (const key$ of [keyNames$.copy_object$, keyNames$.toggle_deletion_mark$, keyNames$.delete_object$, keyNames$.post_object$, keyNames$.cancel_posting$]) {
        if (commands$[key$]) commands$[key$].current_row_use$ = ui_enum_current_row_use.use$
    }
    return commands$
}

function independentRegisterForm$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
) {
    const manager$ = item$.form$.layout_states_$.manager$ as DynamicViewManager$ | undefined
    const form$ = manager$?.form_class_$.standard_forms_$?.sys_ui_memory_object_properties
    if (!manager$ || !form$) throw new Error("Independent register editor form is unavailable")
    return {manager$, form$}
}

function openIndependentRegisterForm$<DataPath$ extends md_dynamic_view, Class$ extends typeof md_independent_info_register>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    type$: Class$,
    recordManager$: InformationRegisterRecordManager$<Class$> = type$.create_record_manager_$(),
) {
    const {manager$, form$} = independentRegisterForm$(item$)
    const draft$ = recordManager$.record_$
    const required$ = {type$: type$.code$, mask$: recordManager$.selected_$() ? TypeCapability.edit : TypeCapability.create}
    const characteristic$ = type$.characteristic_editor_$?.()
    return form$.open_$( {
        owner$: item$.form$,
        window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
        view_mode$: ui_enum_form_view_mode.floating$,
        main$: draft$,
        write_capability_$: required$,
        read_only$: item$.object_forms_read_only_$ || !typeAllows$(item$.form$, required$),
        ...(characteristic$ ? {characteristic_editor$: characteristic$} : {}),
        ...(recordManager$.selected_$() && item$.form$.main_field_$ === item$
            ? {row_object_item_$: item$} : {}),
        before_accept$: item$.object_forms_read_only_$ ? undefined : async value$ => {
            if (item$.object_forms_read_only_$ || !typeAllows$(item$.form$,required$)) return false
            if (!(value$ instanceof type$)) throw new Error("Register editor returned an invalid record")
            if (value$ !== draft$) throw new Error("Register editor draft identity changed")
            const clearCharacteristic$ = characteristic$ && recordManager$.selected_$() &&
                Reflect.get(draft$, characteristic$.value$.name$) == null
            await manager$.run_long_operation_$(async () => {
                if (clearCharacteristic$) await recordManager$.delete_$()
                else await recordManager$.write_$()
            })
            await notifyChanged$(type$)
            return true
        },
    })
}

async function openCurrentDynamicViewRow$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    current$: () => boolean = () => true,
) {
    const mainTable$ = item$.data_path$.main_table$
    if (!mainTable$) return false
    if (!typeAllows$(item$.form$,{type$: mainTable$.code$})) {
        if (!item$.form$.layout_states_$.manager$?.capabilities$?.epoch$())
            throw new Error("The server did not return access rights for this session. Refresh the application. If the problem persists, ask the administrator to check the PostgreSQL runtime.")
        return false
    }
    if (item$.reference_choice_$) return item$.select_reference_$(true)
    if (item$.choice_mode$ || item$.form$.parameters$.choice_mode$) return false
    if (mainTable$ === md_independent_info_register || mainTable$.prototype instanceof md_independent_info_register) {
        const key$ = item$.branch_tree_$ ? undefined : item$.current_key_$()
        if (!Array.isArray(key$)) return false
        const {manager$} = independentRegisterForm$(item$)
        const registerType$ = mainTable$ as typeof md_independent_info_register
        const exactKey$ = independentRegisterKeyFromDynamicView$(registerType$, key$)
        const recordManager$ = registerType$.create_record_manager_$(exactKey$ as never, exactKey$)
        await manager$.run_long_operation_$(() => recordManager$.read_$())
        if (!current$() || !typeAllows$(item$.form$,{type$: mainTable$.code$}) || JSON.stringify(key$) !== JSON.stringify(item$.current_key_$())) return false
        void openIndependentRegisterForm$(item$, registerType$, recordManager$)
        return true
    }
    const selectedRef$ = () => {
        if (!item$.data_path$.custom_query$ && isRecorderRegister$(mainTable$)) {
            const row$ = item$.current_row$ as unknown as Row<dynamic_view_stub_row> | undefined
            const key$ = row$ && item$.selection_key_$(row$)
            // A recorder register's published primary key starts with recorder$, even when that column is hidden.
            const guid$ = Array.isArray(key$) ? key$[0] : undefined
            if (typeof guid$ !== "string") return
            const code$ = Number.parseInt(guid$.slice(-4), 16)
            const type$ = recorderDocumentMembers$(mainTable$.fields_$.recorder$.value_type$)
                .find(member$ => (member$.code$ & 0xffff) === code$)
            return type$ && getRef$(type$, strictPersistentGuidForType$(type$, guid$, "Movement recorder"))
        }
        if (hasReferenceObjectForm$(mainTable$)) return (item$.current_data$ as unknown as dynamic_view_stub_row | undefined)?.ref$
    }
    const ref$ = selectedRef$()
    if (!isRef$(ref$) || !hasReferenceObjectForm$(ref$.metadata_$) || !typeAllows$(item$.form$, {type$: ref$.metadata_$.code$})) return false
    const type$ = ref$.metadata_$
    const {manager$} = persistentObjectForm$(item$, type$)
    const object$ = await manager$.run_long_operation_$(() => ref$.get_object_$())
    if (!object$ || !current$() || !typeAllows$(item$.form$,{type$: mainTable$.code$}) ||
        !typeAllows$(item$.form$, {type$: type$.code$}) || ref$ !== selectedRef$()) return false
    void openPersistentObjectForm$(item$, type$, object$)
    return true
}

function independentRegisterCommands$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    type$: typeof md_independent_info_register,
    selectedKey$ = item$.branch_tree_$ ? undefined : item$.current_key_$(),
) {
    const title$ = type$.list_presentation$ || type$.description$ || type$.name$
    return {
        add$: sys_ui_form_command.adjust_value$({
            title$: "Create", shortcut$: {key$: "Insert"},
            picture$: sys_ui_picture.adjust_value$({icon$: addIcon}),
            action$: () => void openIndependentRegisterForm$(item$, type$),
        }),
        ...(Array.isArray(selectedKey$) ? {
            edit$: sys_ui_form_command.adjust_value$({
                title$: "Edit", shortcut$: {key$: "F2"},
                picture$: sys_ui_picture.adjust_value$({icon$: editIcon}),
                current_row_use$: ui_enum_current_row_use.use$,
                action$: () => item$.open_current_row_$(),
            }),
            delete$: sys_ui_form_command.adjust_value$({
                title$: `Delete ${title$}`, shortcut$: {key$: "Delete"},
                picture$: sys_ui_picture.adjust_value$({icon$: deleteIcon}),
                current_row_use$: ui_enum_current_row_use.use$,
                action$: async () => {
                    const key$ = item$.current_key_$()
                    if (!Array.isArray(key$)) throw new Error("Complete register row key is unavailable")
                    const answer$ = await doQueryBox$("Delete the selected register record?",
                        ui_enum_question_dialog_mode.yes_no$, 0, undefined, `Delete ${title$}`, undefined,
                        {owner$: item$.form$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                            view_mode$: ui_enum_form_view_mode.floating$})
                    if (answer$ !== ui_enum_dialog_return_code.yes$) return
                    const {manager$} = independentRegisterForm$(item$)
                    const exactKey$ = independentRegisterKeyFromDynamicView$(type$, key$)
                    const recordManager$ = type$.create_record_manager_$(exactKey$ as never, exactKey$)
                    await manager$.run_long_operation_$(() => recordManager$.read_$())
                    if (item$.object_forms_read_only_$ || !typeAllows$(item$.form$,{type$: type$.code$,mask$: TypeCapability.delete})) return
                    await manager$.run_long_operation_$(() => recordManager$.delete_$())
                    await notifyChanged$(type$)
                },
            }),
        } : {}),
    }
}

export function dynamicViewAutomaticCommands$<DataPath$ extends md_dynamic_view>(
    item$: sys_ui_f_dynamic_view<DataPath$>,
    row$?: Row<dynamic_view_stub_row>,
) {
    const dynamicView$ = item$.data_path$
    if (!(dynamicView$ instanceof md_dynamic_view)) return
    const refresh$ = standardObjectCommand$("Refresh", () => item$.refresh_characteristic_list_$(), "F5")
    refresh$.picture$ = sys_ui_picture.adjust_value$({icon$: refreshIcon})
    const mainTable$ = dynamicView$.main_table$
    const commands$: Record<string, sys_ui_form_command> = {}
    if (!mainTable$ || mainTable$ === sys_event_log_entry || item$.automatic_object_commands$ === false || item$.choice_mode$ || item$.form$.parameters$.choice_mode$) return {refresh$}
    if (standardObjectType$(mainTable$) || mainTable$.prototype instanceof md_enum) {
        commands$.find_references$ = standardObjectCommand$("Find references", () => {
            const ref$ = (item$.current_data$ as unknown as dynamic_view_stub_row | undefined)?.ref$
            return findReferencesForm$(item$.form$, isRef$(ref$) ? ref$.ref_guid_$ : undefined, isRef$(ref$) ? String(ref$) : undefined)
        }, undefined, true)
        commands$.find_references$.current_row_use$ = ui_enum_current_row_use.use$
    }
    const selected$ = (row$ ?? item$.current_data$ as unknown as dynamic_view_stub_row | undefined)?.ref$
    const permitted$ = (values$: Record<string,sys_ui_form_command>) => permittedCommands$(item$.form$,values$,mainTable$.code$,
        undefined, TypeCapability.edit, false, isRef$(selected$) ? selected$.ref_guid_$ : undefined, item$.object_forms_read_only_$)
    if (mainTable$ === md_independent_info_register || mainTable$.prototype instanceof md_independent_info_register) {
        if (item$.branch_tree_$) return {refresh$}
        const {add$, edit$, delete$: deleteCommand$} = independentRegisterCommands$(item$, mainTable$ as typeof md_independent_info_register, row$ ? item$.selection_key_$(row$) : undefined)
        if ((!item$.object_forms_read_only_$ || capabilitiesFor$(item$.form$)?.showUnavailable$(mainTable$.code$)) && item$.change_row_set$ !== false) {
            commands$.add_register_record$ = add$
            if (deleteCommand$) commands$.delete_register_record$ = deleteCommand$
        }
        if (edit$) {
            const viewOnly$ = item$.object_forms_read_only_$ || !typeAllows$(item$.form$, {type$: mainTable$.code$, mask$: TypeCapability.edit})
            if (viewOnly$) {
                if (capabilitiesFor$(item$.form$)?.showUnavailable$(mainTable$.code$)) {
                    commands$.edit_register_record$ = standardObjectCommand$("Edit", undefined)
                    commands$.edit_register_record$.picture$ = edit$.picture$
                    commands$.edit_register_record$.current_row_use$ = ui_enum_current_row_use.use$
                }
                edit$.title$ = "View"
                edit$.picture$ = sys_ui_picture.adjust_value$({icon$: viewIcon})
            }
            commands$[viewOnly$ ? keyNames$.view_object$ : keyNames$.edit_register_record$] = edit$
        }
        return permitted$({...commands$, refresh$})
    }
    if (standardObjectType$(mainTable$))
        return permitted$({...persistentObjectCommands$(item$, mainTable$ as Md_persistent, item$.object_forms_read_only_$, row$), ...commands$, refresh$})
    return permitted$({...commands$,refresh$})
}

function dynamicViewAutomaticCommandGroups$<DataPath$ extends md_dynamic_view>(item$: sys_ui_f_dynamic_view<DataPath$>) {
    const view$ = item$.data_path$
    if (!(view$ instanceof md_dynamic_view)) return []
    const lockedGrouping$ = () => {
        const structure$ = view$.settings$?.firstRow?.structure$
        return listSettingLocked$(structure$?.view_mode$) || [...structure$?.items$.iterate(true) ?? []].some(row$ => listSettingLocked$(row$[STORE_PATH].group$?.view_mode$))
    }
    if (lockedGrouping$()) return []
    const capabilities$ = projectDynamicViewSettings$(view$)
    const active$ = effectiveDynamicViewGrouping$(view$, capabilities$).map(level$ => level$.path$)
    const pathKey$ = (path$: readonly number[]) => JSON.stringify(path$)
    const mutate$ = async (paths$: readonly (readonly number[])[], representation$?: ui_enum_table_representation) => {
        if (lockedGrouping$()) return
        const ownerSettings$ = view$.settings$?.firstRow ?? view$.settings$.addLast({})
        ownerSettings$.structure$.user_setting_id$ ||= crypto.randomUUID()
        replaceListGroupingFields$(ownerSettings$.structure$, paths$.map(path$ => q_group_field.adjust_value$({
            use$: true, field$: q_field.adjust_value$({path$: [...path$]})
        })))
        if (representation$) item$.representation$ = representation$
        await item$.refresh_$()
        invalidateUI()
    }
    const options$: {key$: string, command$: sys_ui_form_command, checked$: boolean, divider_before_$?: boolean}[] = [
        {key$: "flat$", checked$: !active$.length && item$.representation$ !== ui_enum_table_representation.tree$,
            command$: sys_ui_form_command.adjust_value$({title$: "Flat list", action$: () => mutate$([], ui_enum_table_representation.list$)})},
    ]
    if (dynamicViewSourceParent$(view$)) options$.push({key$: "hierarchy$",
        checked$: !active$.length && item$.representation$ === ui_enum_table_representation.tree$,
        command$: sys_ui_form_command.adjust_value$({title$: "Hierarchy", action$: () => mutate$([], ui_enum_table_representation.tree$)})})
    const groupable$ = new Set(capabilities$.group_fields$.map(field$ => qFieldKey$(field$.field$)))
    const visibleFields$ = item$.automatic_group_columns_$().filter(field$ => groupable$.has(qFieldKey$(field$.available_field$.field$)))
    visibleFields$.forEach((field$, index$) => {
        const path$ = field$.path$
        const key$ = pathKey$(path$)
        options$.push({key$: `column_${index$}$`, divider_before_$: index$ === 0,
            checked$: active$.some(level$ => pathKey$(level$) === key$),
            command$: sys_ui_form_command.adjust_value$({title$: field$.title$ || field$.name$,
                action$: event$ => {
                    const paths$ = event$.ctrl_key$ && active$.length
                        ? active$.some(level$ => pathKey$(level$) === key$) ? active$ : [...active$, path$]
                        : [path$]
                    if (paths$.length > 16) throw new Error("Dynamic View permits at most 16 grouping levels")
                    return mutate$(paths$, ui_enum_table_representation.list$)
                }}),
        })
    })
    return options$.length > 1 || active$.length ? [{key$: "group_by$", title$: "Group by", options$}] : []
}

function MaterializedDynamicViewJSX<DataPath$ extends md_dynamic_view>(
    {item$}: {item$: sys_ui_f_dynamic_view<DataPath$>},
) {
    const [mounted$, setMounted$] = useState(false)
    const [error$, setError$] = useState<unknown>()
    useLayoutEffect(() => {
        let active$ = true
        if (!item$.begin_mount_$()) return () => { active$ = false }
        const initialize$ = () => {
            if (!active$) return
            item$.initialize_view_$()
            setMounted$(true)
        }
        const capabilities$ = item$.load_characteristic_capabilities_$()
        if (capabilities$) void capabilities$.then(loaded$ => {
            if (active$ && loaded$ !== false) initialize$()
        }).catch(error$ => {
            if (active$) setError$(error$)
        })
        else initialize$()
        return () => { active$ = false; item$.dispose_window_$() }
    }, [item$])
    if (!(item$.data_path$ instanceof md_dynamic_view)) throw new Error("Dynamic View data_path$ must resolve to md_dynamic_view")
    if (error$) return <div role="alert">{operationErrorMessages$(error$, "Characteristic fields could not be loaded")[0]?.text$}</div>
    if (!mounted$) return null
    return <>{item$.visible$ !== false && item$.characteristic_kind_control_$}
        <MaterializedTreeJSX item$={item$}/>
        {item$.visible$ !== false && item$.search_state_$.editor_open$ && <DynamicSearchEditor$ controller$={item$}/>}
    </>
}

function decodeDynamicViewResponse$(responseJson$: Record<string, unknown>, mainTable$: Md_object | null,
    fields$: readonly DynamicViewEffectiveField$[], rowKey$: boolean) {
    const dataFieldId$ = String(q_dynamic_view_api_res.fields_$.data$.code$)
    const refsFieldId$ = String(q_dynamic_view_api_res.fields_$.refs$.code$)
    const responseKeys$ = Object.keys(responseJson$)
    if (responseKeys$.length !== 2 || !responseKeys$.includes(dataFieldId$) || !responseKeys$.includes(refsFieldId$)) {
        throw new Error("Dynamic View response contains unknown or missing field ids")
    }
    const dataJson$ = responseJson$[dataFieldId$]
    const refsJson$ = responseJson$[refsFieldId$]
    if (!Array.isArray(dataJson$)) throw new Error("Dynamic View response data must be an array")
    if (!Array.isArray(refsJson$)) throw new Error("Dynamic View response refs must be an array")

    const data$ = dataJson$.map((row$, index$) => {
        if (!Array.isArray(row$) || row$.length !== fields$.length + 2 ||
            !Number.isSafeInteger(row$[0]) || Number(row$[0]) < 0 ||
            !(typeof row$[1] === "string" || typeof row$[1] === "number" && Number.isFinite(row$[1]) ||
                typeof row$[1] === "boolean" || Array.isArray(row$[1]) && row$[1].length > 0 &&
                row$[1].every(value$ => value$ === null || ["string", "number", "boolean"].includes(typeof value$))) ||
            rowKey$ !== Array.isArray(row$[1])) {
            throw new Error(`Dynamic View data row ${index$} is invalid`)
        }
        const key$ = typeof row$[1] === "string" && mainTable$ && mainTable$.prototype instanceof md_persistent
            ? strictPersistentGuidForType$(mainTable$ as Md_persistent, row$[1], `Dynamic View data row ${index$} reference`)
            : row$[1] as string | number | boolean | readonly unknown[]
        const values$ = row$.slice(2)
        return [Number(row$[0]), key$, ...values$] as Q_dynamic_view_api_data_row
    })
    const refs$ = refsJson$.map((row$, index$) => {
        if (!row$ || typeof row$ !== "object" || Array.isArray(row$)) {
            throw new Error(`Dynamic View reference row ${index$} is invalid`)
        }
        return {...row$} as Q_dynamic_view_api_ref
    })
    return {data$, refs$}
}

function dynamicViewValueText$(value$: unknown, field$: DynamicViewEffectiveField$): string {
    const type$ = field$.value_type$
    if (value$ === null || value$ === undefined || value$ === "") return ""
    if (Array.isArray(value$)) return value$.map(value$ => dynamicViewValueText$(value$, field$)).filter(Boolean).join(", ")
    if (value$ && typeof value$ === "object" && !(value$ instanceof md_object) &&
        type$ && (type$ === md_memory_object || type$.prototype instanceof md_memory_object)) {
        return String(type$.adjust_value$(value$))
    }
    return tableCellText$(value$, type$, field$.source_field$?.name$ ?? field$.name$)
}

type PreparedDynamicViewRow$ = {
    readonly level$: number
    readonly key$: string | number | boolean | readonly unknown[]
    readonly identity$: string
    readonly ref$?: Ref<md_persistent>
    readonly values$: readonly unknown[]
}

type PreparedDynamicViewBranchPayload$ = {
    readonly kind$: 1 | 2
    readonly key$: DynamicViewBranchValue$
    readonly row_data$: dynamic_view_stub_row
}

function prepareDynamicViewRows$(
    data$: readonly Q_dynamic_view_api_data_row[],
    fields$: readonly DynamicViewEffectiveField$[],
    refsByGuid$: ReadonlyMap<string, Ref<md_persistent>>,
    context$: string,
    resolutionRoot$: Md_root,
    keyIsRef$: boolean,
): readonly PreparedDynamicViewRow$[] {
    const identities$ = new Set<string>()
    let availableLevels$ = 0
    return data$.map(([level$, key$, ...rawValues$]) => {
        const identity$ = JSON.stringify(key$)
        if (identities$.has(identity$)) throw new Error(`${context$} contains duplicated row key: ${identity$}`)
        identities$.add(identity$)
        if (level$ > availableLevels$) throw new Error(`${context$} row ${identity$} skips hierarchy level ${level$}`)
        availableLevels$ = level$ + 1
        const ref$ = keyIsRef$ && typeof key$ === "string" ? refsByGuid$.get(key$) : undefined
        if (keyIsRef$ && !ref$) throw new Error(`${context$} row references absent presentation data: ${key$}`)
        const values$ = rawValues$.map((value$, index$) => {
            const field$ = fields$[index$]
            const fieldContext$ = `${context$} field ${field$.title$}`
            return field$.source_field$
                ? materializeServerFieldValue$(
                    field$.source_field$,
                    value$,
                    refsByGuid$,
                    fieldContext$,
                    resolutionRoot$,
                )
                : materializeServerRoleValue$(
                    field$.value_role$,
                    field$.value_type$,
                    value$,
                    refsByGuid$,
                    fieldContext$,
                    resolutionRoot$,
                )
        })
        return {level$, key$, identity$, ref$, values$}
    })
}

function dynamicViewSourceRows$(source$: Tree<dynamic_view_stub_row>,
    rowKeys$: WeakMap<Row<dynamic_view_stub_row>, PreparedDynamicViewRow$["key$"]>) {
    const rows$ = new Map<string, Row<dynamic_view_stub_row>>()
    for (const row$ of source$.iterate(true)) {
        const key$ = rowKeys$.get(row$)
        const identity$ = key$ === undefined ? undefined : JSON.stringify(key$)
        if (!identity$ || rows$.has(identity$)) throw new Error(`Dynamic View source contains an invalid or duplicated row key: ${identity$}`)
        rows$.set(identity$, row$)
    }
    return rows$
}

function reconcileDynamicViewRows$(
    source$: Tree<dynamic_view_stub_row>,
    data$: readonly PreparedDynamicViewRow$[],
    fields$: readonly DynamicViewEffectiveField$[],
    oldRowsByGuid$: Map<string, Row<dynamic_view_stub_row>>,
    rowKeys$: WeakMap<Row<dynamic_view_stub_row>, PreparedDynamicViewRow$["key$"]>,
    pinnedRow$?: Row<dynamic_view_stub_row>,
) {
    const refKey$ = keyNames$.ref$
    const desiredKeys$ = new Set(data$.map(row$ => row$.identity$))
    for (const [identity$, row$] of oldRowsByGuid$) {
        if (!desiredKeys$.has(identity$) && row$ !== pinnedRow$) row$.delete()
    }

    const parentRows$: Row<dynamic_view_stub_row>[] = []
    const siblingIndexes$ = new Map<Row<dynamic_view_stub_row> | undefined, number>()
    for (const {level$, key$, identity$, ref$, values$} of data$) {
        parentRows$.length = level$
        const parent$ = level$ ? parentRows$[level$ - 1] : undefined
        let row$ = oldRowsByGuid$.get(identity$)
        if (row$ && (!source$.contains_current_row$(row$) || row$.parentRow !== parent$)) {
            if (source$.contains_current_row$(row$)) row$.delete()
            row$ = undefined
        }
        row$ ??= parent$ ? parent$.addChild({ref$}) : source$.addLast({ref$})
        rowKeys$.set(row$, key$)
        if (ref$) row$.set(refKey$, ref$)
        fields$.forEach((field$, index$) => row$.set(field$.name$ as DollarKey, values$[index$]))
        row$.set(keyNames$.default_picture_$, standardRowPictureIndex$(row$, ref$?.metadata_$))
        const siblingIndex$ = siblingIndexes$.get(parent$) ?? 0
        row$.move(siblingIndex$ - row$.getIndex())
        siblingIndexes$.set(parent$, siblingIndex$ + 1)
        parentRows$[level$] = row$
    }
}

export type Sys_ui_f_dynamic_view = typeof sys_ui_f_dynamic_view
export interface DynamicViewTotals$ {
    count$: number
    sums$: readonly number[]
    selection$: string
}

export interface DynamicViewReport$ extends DynamicViewTotals$ {
    columns$: readonly {name$: DynamicViewEffectiveField$["name$"], title$: string, sum$?: number}[]
    rows$: readonly (string | number)[][]
}

export class sys_ui_f_dynamic_view<DataPath$ extends md_dynamic_view = md_dynamic_view<Record<never, never>>>
    extends sys_ui_f_tree_view<DataPath$> {
    /** On a new grouping, show its top level without seeking the previously selected leaf. */
    declare start_grouping_at_root_$?: boolean
    private declare required_filter_$?: Readonly<Record<string, unknown>>
    private declare selection_query_$?: string
    private declare report_binding_$?: {
        measures$: () => readonly unknown[]
        update$: (result$: DynamicViewTotals$ | "loading" | "failed") => void
    }

    /** Bind before first load. Every accepted window owns its totals. */
    bind_report_$(measures$: () => readonly unknown[], update$: (result$: DynamicViewTotals$ | "loading" | "failed") => void) {
        if (this.report_binding_$) throw new Error("Dynamic View already has a report")
        this.report_binding_$ = {measures$, update$}
        return async () => {
            const revision$ = this.search_load_revision_$
            const result$ = await this.export_report_$()
            if (revision$ !== this.search_load_revision_$ || !result$) throw new Error("The selection changed. Run the report again.")
            return result$
        }
    }

    private report_measures_$() {
        return this.report_binding_$!.measures$().map(path$ => {
            const parts$ = (path$ as {[PROXY_PATH]?: readonly string[]})?.[PROXY_PATH]
            const field$ = parts$?.length === 2 && parts$[0] in {row$: 1}
                ? this.display_fields_$().find(field$ => field$.name$ === parts$[1]) : undefined
            if (!field$) throw new Error("Invalid Dynamic View measure")
            return field$
        })
    }

    private report_projection_$(fields$: readonly DynamicViewEffectiveField$[]) {
        const indexes$ = this.report_measures_$().map(measure$ => {
            const index$ = fields$.findIndex(field$ => field$.name$ === measure$.name$)
            if (index$ < 0) throw new Error("Missing Dynamic View measure")
            return index$
        })
        return {indexes$, flags$: fields$.map((_, index$) => indexes$.includes(index$))}
    }

    private take_report_$(body$: Record<string, unknown>, fields$: readonly DynamicViewEffectiveField$[]) {
        const {indexes$, flags$} = this.report_projection_$(fields$)
        const report$ = body$[q_dynamic_view_api_res.fields_$.report$.code$]
        delete body$[q_dynamic_view_api_res.fields_$.report$.code$]
        if (!Array.isArray(report$) || report$.length !== 2 || !Number.isSafeInteger(report$[0]) || report$[0] < 0 ||
            !Array.isArray(report$[1]) || report$[1].length !== flags$.filter(Boolean).length || !report$[1].every(Number.isFinite))
            throw new Error("Invalid View report totals")
        let next$ = 0
        const columns$ = fields$.map((field$, index$) => ({
            name$: field$.name$, title$: field$.title$, sum$: flags$[index$] ? report$[1][next$++] as number : undefined,
        }))
        return {count$: report$[0] as number, sums$: indexes$.map(index$ => columns$[index$].sum$!), columns$}
    }

    // Both the report and the empty list describe only filters the user can see.
    private active_filter_rows_$() {
        const filter$ = this.data_path$?.settings$?.firstRow?.filter$
        if (!filter$ || listSettingLocked$(filter$.view_mode$)) return []
        function active$(row$: Row<q_filter$items>): boolean {
            const {filter_item$: item$, filter_item_group$: group$} = row$[STORE_PATH]
            const node$ = item$ ?? group$
            if (!node$?.use$ || listSettingLocked$(node$.view_mode$)) return false
            if (item$) return true
            for (const child$ of row$.children) if (active$(child$)) return true
            return false
        }
        return [...filter$.items$].filter(active$)
    }

    private report_caption_$() {
        const fields$ = this.automatic_group_columns_$()
        const search$ = this.search_state_$.applied$
        const filters$ = this.active_filter_rows_$()
        const grouped$ = filters$.some(row$ => row$[STORE_PATH].filter_item_group$)
        const filterLabel$ = grouped$ ? "List filter group" : filters$.map(row$ => {
            const item$ = row$[STORE_PATH].filter_item$!
            if (item$.presentation$) return item$.presentation$
            const field$ = fields$.find(field$ => qFieldKey$(field$.available_field$.field$) === qFieldKey$(item$.left_value$))
            const value$ = item$[STORE_PATH].right_value$?.value$
            if (!field$ || value$ == null || dynamicViewFilterFields$(item$).length > 1) return "List filter applied"
            const operator$ = item$.comparison_type$.ref_guid_$ === q_comparison.equal$.ref_guid_$ ? "=" : item$.comparison_type$.description$
            return field$.title$ + " " + operator$ + " " + dynamicViewValueText$(value$, field$)
        }).join(" · ")
        return [filterLabel$, search$.text$ ? "Search: " + search$.text$ :
                search$.conditions$.length ? "Search conditions applied" : ""].filter(Boolean).join(" · ")
    }

    private async export_report_$(): Promise<DynamicViewReport$ | undefined> {
        const request$ = this.request_payload_$
        const signature$ = JSON.stringify(request$)
        const fields$ = [...this.automatic_group_columns_$()]
        for (const measure$ of this.report_measures_$()) {
            if (!fields$.some(field$ => field$.name$ === measure$.name$)) fields$.push(measure$)
        }
        const {flags$} = this.report_projection_$(fields$)
        const mainTable$ = this.data_path$.main_table$
        const owner$ = mainTable$ && metadataTypeRoot$(mainTable$).prototype instanceof md_metadata ? mainTable$ : this.form$.form_class_$
        const response$ = await fetchPost<Record<string, unknown>>("runtime/view", {
            ...request$,
            [q_dynamic_view_api_req.fields_$.columns$.code$]: fields$.map(field$ => qFieldQueryPath$(field$.available_field$.field$)),
            [q_dynamic_view_api_req.fields_$.report$.code$]: [true, ...flags$],
        }, configurationRequestContext$(owner$), this.form$.lifetime_signal_$)
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || signature$ !== JSON.stringify(this.request_payload_$)) return
        if (response$.ok !== 1) throw operationResponseError$(response$, "View report failed")
        const {ok: _ok$, msg: _msg$, configuration_version: _version$, ...body$} = response$
        const totals$ = this.take_report_$(body$, fields$)
        const rowKey$ = mainTable$ ? !(mainTable$.prototype instanceof md_persistent)
            : this.data_path$.key_type$?.ref_guid_$ === q_dynamic_list_key_type.row_key$.ref$.ref_guid_$
        const {data$, refs$} = decodeDynamicViewResponse$(body$, mainTable$, fields$, rowKey$)
        if (data$.length !== totals$.count$) throw new Error("Incomplete View report")
        const root$ = metadataTypeRoot$(owner$)
        const presentations$ = prepareReferencePresentations$(refs$, root$, "Dynamic View report")
        const rows$ = prepareDynamicViewRows$(data$, fields$, presentations$.refs_by_guid$, "Dynamic View report", root$,
            !!mainTable$ && mainTable$.prototype instanceof md_persistent)
        applyPreparedReferencePresentations$(presentations$)
        return {
            ...totals$, selection$: this.report_caption_$(),
            rows$: rows$.map(row$ => row$.values$.map((value$, index$) => typeof value$ === "number" ? value$ :
                dynamicViewValueText$(value$, fields$[index$]))),
        }
    }

    get object_forms_read_only_$(): boolean {
        return !!(this.rows_read_only_$ || this.form$.Form$.read_only$ || this.form$.parameters$.read_only$)
    }

    set_reference_filter_$(filter$?: {field$: import("src/platform/metadata/metadata").attr_field, refs$: readonly Ref<md_persistent>[]},
        parameters$?: readonly EffectiveChoiceParameter$[], type$?: Md_root) {
        const conditions$: {path$: readonly number[], values$: readonly unknown[]}[] = []
        if (filter$) {
            if (!filter$.refs$.length) throw new Error("A related list requires a reference")
            conditions$.push({path$: [metadataFieldId$(filter$.field$)], values$: filter$.refs$})
        }
        for (const {parameter$, values$} of parameters$ ?? []) {
            const field$ = parameter$.field$
            if (field$?.root_type$ && field$.root_type$ === type$)
                conditions$.push({path$: metadataPathToJSON$(choicePathResolved$(field$), type$) as number[], values$})
        }
        if (!conditions$.length) {delete this.required_filter_$; return}
        const items$ = conditions$.map(({path$, values$}) => ({filter_item$: {
            use$: true, view_mode$: q_settings_item_view_mode.inaccessible$, left_value$: {path$: [...path$]},
            comparison_type$: values$.length === 1 ? q_comparison.equal$ : q_comparison.in_list$,
            right_value$: values$.length === 1 ? {value$: sys_any_scalar_ref_union.adjust_value$(values$[0])} :
                {values$: values$.map(value$ => ({value$: sys_any_scalar_ref_union.adjust_value$(value$)}))},
        }}))
        this.required_filter_$ = q_filter.adjust_value$({items$}).toJSON("0") as Record<string, unknown>
    }

    private get link_route_$() {
        const type$ = this.data_path$?.main_table$, manager$ = this.form$.layout_states_$.manager$ as DynamicViewManager$ | undefined
        if (this.automatic_object_commands$ === false || !type$ || type$ === sys_event_log_entry || type$.prototype instanceof md_enum || !(type$.prototype instanceof md_persistent) || this.form$.parameters$.list_class$ !== type$ ||
            !manager$?.copy_system_link_$ || !manager$.route_for_$ || !globalThis.navigator?.clipboard?.writeText ||
            !typeAllows$(this.form$, {type$: type$.code$, mask$: TypeCapability.view})) return
        return manager$.route_for_$(type$)
    }

    get command_multi_select_$() {
        const type$ = this.data_path$?.main_table$
        if (!type$ || this.choice_mode$ || this.form$.parameters$.choice_mode$) return false
        if (this.automatic_object_commands$ !== false && standardObjectType$(type$) &&
            !this.object_forms_read_only_$ &&
            [...(this.change_row_set$ !== false ? [TypeCapability.delete, ...(type$.fields_$.is_deleted$ instanceof attr_standard ? [TypeCapability.mark] : [])] : []),
                ...(postingField$(type$) ? [TypeCapability.post, TypeCapability.unpost] : [])]
                .some(mask$ => typeAllows$(this.form$, {type$: type$.code$, mask$}) || capabilitiesFor$(this.form$)?.showUnavailable$(type$.code$))) return true
        return this.automatic_object_commands$ !== false && formCommands$(this.form$).some(command$ => (!command$.modifies_data$ || !this.object_forms_read_only_$) && commandCategory$(command$) === sys_command_group_category.form_command_bar$ &&
            commandMode$(command$) === sys_command_parameter_usage_mode.multi_row$ &&
            command$.visible_for$?.(formCommandContext$(this.form$)) !== false && typeAllows$(this.form$, commandRequirement$(command$)) && commandTypes$(command$).some(parameter$ => metadataIs$(type$, parameter$)))
    }

    selection_key_$(row$: Row<dynamic_view_stub_row>): FormRowKey$ | undefined {
        if (!this.branch_tree_$) return this.row_keys_map_$.get(row$)
        const entry$ = this.branch_tree_$.node_for_row_$(row$.id)?.payload$
        return entry$?.kind$ === 1 ? entry$.key$ ?? undefined : undefined
    }

    private current_command_refs_$() {
        const ref$ = (this.current_data$ as unknown as dynamic_view_stub_row | undefined)?.ref$
        return isRef$(ref$) ? [ref$] : []
    }

    private selected_command_refs_$() {
        const type$ = this.data_path$.main_table$
        return type$?.prototype instanceof md_persistent ? this.selected_rows$.flatMap(key$ =>
            typeof key$ === "string" ? [getRef$(type$ as Md_persistent, key$)] : []) : []
    }

    get_row_commands_$(data$: TreeDataPathRuntimeRow<DataPath$>) {
        const row$ = data$ as unknown as Row<dynamic_view_stub_row>, ref$ = row$.ref$
        if (this.selection_key_$(row$) === undefined) return []
        const standard$ = Object.entries(dynamicViewAutomaticCommands$(this, row$) ?? {})
            .filter(([, command$]) => command$.current_row_use$ === ui_enum_current_row_use.use$)
            .map(([key$, command$]) => ({key$, command$}))
        const type$ = this.data_path$.main_table$
        const configured$ = this.automatic_object_commands$ !== false && !this.choice_mode$ && !this.form$.parameters$.choice_mode$ && type$ && isRef$(ref$) ? configurationCommandGroups$(this.form$, type$, () => [ref$],
            {mode$: sys_command_parameter_usage_mode.single_row$, readOnly$: this.object_forms_read_only_$}).flatMap(group$ => group$.options$) : []
        return [...standard$, ...configured$]
    }

    get_bulk_commands_$() {
        const type$ = this.data_path$.main_table$
        const authored$ = super.get_bulk_commands_$()
        if (!type$ || !this.selected_rows$.length || !this.command_multi_select_$ || this.automatic_object_commands$ === false) return authored$
        const refs$ = this.selected_command_refs_$()
        if (!refs$.length || refs$.length !== this.selected_rows$.length) return authored$
        const standard$ = !this.object_forms_read_only_$ && standardObjectType$(type$)
            ? bulkObjectCommands$(this.form$, type$ as Md_persistent, refs$,
                () => !this.object_forms_read_only_$, operation$ => persistentObjectForm$(this, type$ as Md_persistent).manager$.run_long_operation_$(operation$), ({written$, skipped$}) => {
                const ids$ = new Set([...written$, ...skipped$].map(r$ => r$.ref_guid_$))
                this.selected_rows$ = this.selected_rows$.filter(key$ => typeof key$ !== "string" || !ids$.has(key$))
            }) : []
        const configured$ = configurationCommandGroups$(this.form$, type$, () => refs$,
            {mode$: sys_command_parameter_usage_mode.multi_row$, readOnly$: this.object_forms_read_only_$}).flatMap(group$ => group$.options$)
        const route$ = this.link_route_$
        const links$ = route$ ? [{key$: "copy-links", command$: standardObjectCommand$("Copy links", () =>
            withObjectCommandErrors$(this.form$, () => navigator.clipboard.writeText(
                refs$.map(ref$ => shareableFormUrl$(route$, ref$.ref_guid_$, true, false)).join("\n"))))}] : []
        return [...authored$, ...standard$.filter(option$ => this.change_row_set$ !== false || option$.key$ === "post" || option$.key$ === "repost" || option$.key$ === "unpost"), ...configured$, ...links$]
    }

    declare load_promise_$?: Promise<void>
    declare load_state_$?: DynamicViewLoadState$
    declare load_error_$?: unknown
    declare load_messages_$?: readonly Sys_ui_operation_message[]
    declare source_$?: Tree<dynamic_view_stub_row>
    private declare text_pending_$?: boolean
    declare effective_fields_$?: readonly DynamicViewEffectiveField$[]
    declare appearance_plan_$?: DynamicViewAppearance$
    private declare appearance_columns_$?: {
        readonly plan$: DynamicViewAppearance$
        readonly fields$: readonly DynamicViewEffectiveField$[]
        readonly automatic$: readonly sys_ui_f_field[] | undefined
        readonly auto_index$: ReadonlyMap<sys_ui_f_field, number>
        readonly columns$: Map<object, {
            readonly name$: string | undefined
            readonly automatic$: boolean
            readonly field$: DynamicViewEffectiveField$ | undefined
            readonly rules$: DynamicViewAppearance$["rules$"]
        }>
    }
    declare request_fields_$?: readonly DynamicViewEffectiveField$[]
    declare auto_columns_$?: readonly sys_ui_f_field[]
    declare search_state_$: q_search_ui_state
    declare readonly path$: {readonly search_state_$: q_search_ui_state; readonly current_row$: TreeDataPathRuntimeRow<DataPath$> | undefined;
        readonly acquisition_resume_revision_$: number; readonly characteristic_kind_$: U<typeof sys_any_scalar_ref_union>;
        readonly characteristic_match_values_$: Record<string, sys_ui_characteristic_value_draft>}
    declare search_enabled$: boolean | null
    declare automatic_object_commands$: boolean | null
    declare on_create_object$?: (draft$: md_persistent) => void
    declare before_initial_load$?: (view$: DataPath$) => void
    declare update_on_data_change$: ui_enum_update_on_data_change
    declare search_additions_$?: sys_ui_addon[]
    declare search_validation_error_$?: string
    declare search_load_revision_$?: number
    declare view_initialized_$?: boolean
    declare search_editor_opener_$?: HTMLElement
    declare search_editor_interaction_$?: import("src/platform/ui/contracts/ui-interaction").UiSearchEditorInteraction$
    declare window_rows_$?: number[]
    declare window_start_value_$?: number
    declare window_total_value_$?: number
    declare window_view_top_$?: number
    declare window_screen_$?: number
    declare window_scroll_target_$?: number
    private declare window_acquisition_$?: {
        readonly index$: number; readonly signal$: AbortSignal; readonly generation$: number
        readonly navigation$: number | undefined; readonly expansion$: number | undefined
    }
    declare window_dirty_$?: boolean
    declare window_disposed_$?: boolean
    declare window_scroll_revision_$?: number
    declare window_timer_$?: ReturnType<typeof setTimeout>
    declare window_failed_top_$?: number
    declare window_pending_$?: {kind$: "refresh" | "viewport" | "seek" | "expand"; index$?: number; ref$?: Ref<md_persistent>; key$?: FormRowKey$; scope$?: string}
    declare private row_subscription_$?: () => void
    declare private form_dispose_$?: () => void
    declare private acquisition_subscription_$?: () => void
    declare private acquisition_revision_$?: number
    declare private deferred_refresh_$?: boolean
    declare private deferred_load_$?: {key$?: FormRowKey$}
    declare private deferred_capabilities_$?: boolean
    declare private last_detail_key_$?: FormRowKey$
    declare window_navigation_index_$?: number
    declare window_rows_by_guid_$?: Map<string, Row<dynamic_view_stub_row>>
    declare private row_keys_$?: WeakMap<Row<dynamic_view_stub_row>, PreparedDynamicViewRow$["key$"]>
    declare window_navigation_revision_$?: number
    declare window_view_size_$?: number
    declare branch_tree_$?: DynamicViewBranchTree$<dynamic_view_stub_row, PreparedDynamicViewBranchPayload$>
    declare branch_initial_revision_$?: number
    declare branch_scopes_$?: Map<string, Q_dynamic_view_api_branch_request["3"]>
    declare branch_response_sequence_$?: number
    declare branch_reconciling_$?: boolean
    declare branch_reconcile_promise_$?: Promise<void>
    declare private branch_disclosure_promise_$?: Promise<void>
    declare branch_expansion_revision_$?: number
    declare branch_structure_signature_$?: string
    declare branch_query_signature_$?: string
    private declare text_applied_query_signature_$?: string
    declare save_browser_settings_$?: () => void
    declare private browser_default_appearance_$?: q_conditional_appearance
    declare private browser_default_order_$?: q_order
    declare private browser_defaults_captured_$?: boolean
    declare private browser_default_filter_$?: q_filter
    declare private browser_default_grouping_$?: ReturnType<q_setting_structure_item_collection["toJSON"]>
    declare private applying_list_options_$?: boolean
    declare characteristic_kind_$: U<typeof sys_any_scalar_ref_union>
    declare characteristic_kind_control_$?: ReactElement
    declare characteristic_match_values_$: Record<string, sys_ui_characteristic_value_draft>
    declare private characteristic_kind_scope_$?: CharacteristicListScope$
    declare private characteristic_kind_subscription_$?: () => void
    declare private active_characteristic_kind_$?: string
    declare private active_characteristic_filters_$?: Record<string, string>
    declare private characteristic_capabilities_request_$?: {readonly signature$: string; readonly operation$: Promise<boolean>}
    declare private capabilities_continuation_$?: {readonly capabilities$: Promise<boolean>; readonly promise$: Promise<void>}
    declare private mount_generation_$?: number
    declare private remount_load_pending_$?: boolean
    declare reconcile_browser_columns_$?: () => void

    get characteristic_capabilities_promise_$() { return this.characteristic_capabilities_request_$?.operation$ }

    get preserve_unavailable_browser_columns_$() { return !!this.characteristic_kind_scope_$ }

    get search_controller_$(): DynamicSearchController$ { return this }

    private settings_resolution_root_$() {
        return metadataResolutionRoot$(this.data_path$, this.data_path$.metadata_$)
    }

    private order_copy_$(order$: q_order) {
        return q_order.adjust_value$(order$.toJSON("0") as any, this.settings_resolution_root_$())
    }

    private capture_browser_defaults_$() {
        if (this.browser_defaults_captured_$) return
        this.browser_defaults_captured_$ = true
        const settings$ = this.data_path$.settings$?.firstRow
        const appearance$ = settings$?.conditional_appearance$
        if (appearance$) this.browser_default_appearance_$ = q_conditional_appearance.adjust_value$(appearance$.toJSON("0") as any, this.settings_resolution_root_$())
        const order$ = settings$?.order$
        if (order$) this.browser_default_order_$ = this.order_copy_$(order$)
        const filter$ = settings$?.filter$
        if (filter$) this.browser_default_filter_$ = q_filter.adjust_value$(filter$.toJSON("0") as any, this.settings_resolution_root_$())
        const structure$ = settings$?.structure$
        if (structure$?.items$.length) this.browser_default_grouping_$ = structure$.toJSON("0")
    }

    reset_browser_order_settings_$() {
        this.capture_browser_defaults_$()
        const settings$ = this.data_path$.settings$?.firstRow ?? this.data_path$.settings$?.addLast({})
        settings$.order$ = this.browser_default_order_$ ? this.order_copy_$(this.browser_default_order_$)
            : q_order.adjust_value$({}, this.settings_resolution_root_$())
    }

    private browser_filter_copy_$(filter$: q_filter) {
        const projection$ = projectDynamicViewSettings$(this.data_path$).projected_field_by_path$
        const copy$ = q_filter.adjust_value$(filter$.toJSON("0") as any, this.settings_resolution_root_$())
        for (const row$ of copy$.items$.iterate(true)) {
            const item$ = row$[STORE_PATH].filter_item$
            if (!item$) continue
            for (const field$ of dynamicViewFilterFields$(item$)) {
                const projected$ = projection$.get(qFieldKey$(field$))
                if (!projected$?.persistent_identity$) return
                field$.path$ = [...projected$.persistent_path$]
            }
        }
        return copy$
    }

    private browser_order_copy_$(order$: q_order) {
        const projection$ = projectDynamicViewSettings$(this.data_path$).projected_field_by_path$
        const copy$ = q_order.adjust_value$(order$.toJSON("0") as any, this.settings_resolution_root_$())
        for (const row$ of copy$.items$.iterate(true)) {
            const field$ = row$[STORE_PATH].order_item$?.field$
            if (!field$) continue
            const projected$ = projection$.get(qFieldKey$(field$))
            if (!projected$?.persistent_identity$) return
            field$.path$ = [...projected$.persistent_path$]
        }
        return copy$
    }

    private browser_group_copy_$(structure$: q_setting_structure_item_collection) {
        const projection$ = projectDynamicViewSettings$(this.data_path$).projected_field_by_path$
        const copy$ = q_setting_structure_item_collection.adjust_value$(structure$.toJSON("0") as any,
            this.settings_resolution_root_$())
        for (const row$ of copy$.items$.iterate(true)) {
            const group$ = row$[STORE_PATH].group$
            if (!group$) continue
            for (const fieldRow$ of group$.group_fields$.items$.iterate(true)) {
                const field$ = fieldRow$[STORE_PATH].group_field$?.field$
                if (!field$) continue
                const projected$ = projection$.get(qFieldPathIds$(field$).join("/"))
                if (!projected$?.persistent_identity$) return
                field$.path$ = [...projected$.persistent_path$]
            }
        }
        return copy$
    }

    private map_appearance_paths_$(appearance$: q_conditional_appearance, saving$: boolean) {
        const caps$ = projectDynamicViewSettings$(this.data_path$)
        for (const row$ of [...appearance$.items$]) {
            const format$ = row$.item$.appearance$
            // Browser preferences may select this site's styles and typed colors only.
            delete format$[STORE_PATH].css_text$
            delete format$[STORE_PATH].class_name$
            if (format$.named_style$ && !Object.values(this.settings_resolution_root_$()?.children ?? {}).includes(format$.named_style$)) {
                row$.delete()
                continue
            }
            const fields$ = [...row$.item$.fields$.items$].map(t$ => t$.field$)
            for (const condition$ of row$.item$.filter$.items$.iterate(true)) {
                const item$ = condition$[STORE_PATH].filter_item$
                if (item$) fields$.push(...dynamicViewFilterFields$(item$))
            }
            const paths$ = fields$.map(f$ => saving$ ? caps$.projected_field_by_path$.get(qFieldKey$(f$)) : caps$.projected_field_by_persistent_path$.get(qFieldKey$(f$)))
            if (paths$.some(p$ => !p$?.persistent_identity$)) {
                if (saving$) return false
                row$.delete()
            } else fields$.forEach((field$, i$) => {field$.path$ = [...(saving$ ? paths$[i$]!.persistent_path$ : paths$[i$]!.request_path$)]})
        }
        return true
    }

    browser_query_settings_$(): {appearance$?: BrowserListQueryOverride$; filter$?: BrowserListQueryOverride$; order$?: BrowserListQueryOverride$; group$: BrowserListGroupingState$} {
        this.capture_browser_defaults_$()
        const settings$ = this.data_path$.settings$?.firstRow
        const filter$ = settings$?.filter$
        const order$ = settings$?.order$
        const structure$ = settings$?.structure$
        const stableFilter$ = filter$ && this.browser_filter_copy_$(filter$)
        const appearance$ = settings$?.conditional_appearance$
        const stableAppearance$ = appearance$?.user_setting_id$ && q_conditional_appearance.adjust_value$(appearance$.toJSON("0") as any, this.settings_resolution_root_$())
        const stableOrder$ = order$ && this.browser_order_copy_$(order$)
        const stableGroup$ = structure$?.user_setting_id$ && this.browser_group_copy_$(structure$)
        return {
            ...(stableAppearance$ && this.map_appearance_paths_$(stableAppearance$, true) ? {appearance$: {
                user_setting_id$: stableAppearance$.user_setting_id$, payload$: stableAppearance$.toJSON("0"),
            }} : {}),
            ...(stableFilter$?.user_setting_id$ ? {filter$: {
                user_setting_id$: stableFilter$.user_setting_id$,
                payload$: stableFilter$.toJSON("0"),
            }} : {}),
            ...(stableOrder$?.user_setting_id$ ? {order$: {
                user_setting_id$: stableOrder$.user_setting_id$,
                payload$: stableOrder$.toJSON("0"),
            }} : {}),
            group$: {
                representation$: this.representation$ === ui_enum_table_representation.tree$ ? "tree" : "list",
                ...(stableGroup$ ? {structure$: {
                    user_setting_id$: stableGroup$.user_setting_id$,
                    payload$: stableGroup$.toJSON("0"),
                }} : {}),
            },
        }
    }

    private repair_browser_filter_$(filter$: q_filter) {
        const available$ = projectDynamicViewSettings$(this.data_path$).projected_field_by_persistent_path$
        for (const row$ of [...filter$.items$.iterate(true)]) {
            const item$ = row$[STORE_PATH].filter_item$
            if (!item$) continue
            const fields$ = dynamicViewFilterFields$(item$)
            const projected$ = fields$.map(field$ => available$.get(qFieldKey$(field$)))
            if (projected$.some(field$ => !field$ || field$.use_restriction$?.condition$ === true &&
                item$.view_mode$?.ref_guid_$ !== q_settings_item_view_mode.inaccessible$.ref_guid_$)) row$.delete()
            else fields$.forEach((field$, index$) => field$.path$ = [...projected$[index$]!.request_path$])
        }
    }

    private repair_browser_order_$(order$: q_order) {
        const available$ = projectDynamicViewSettings$(this.data_path$).projected_field_by_persistent_path$
        for (const row$ of [...order$.items$.iterate(true)]) {
            const item$ = row$[STORE_PATH].order_item$
            if (!item$) continue
            const projected$ = available$.get(qFieldKey$(item$.field$))
            if (!projected$ || !dynamicViewFieldOrderable$(projected$)) row$.delete()
            else item$.field$.path$ = [...projected$.request_path$]
        }
    }

    private repair_browser_group_$(structure$: q_setting_structure_item_collection) {
        const capabilities$ = projectDynamicViewSettings$(this.data_path$)
        const groupable$ = new Set(capabilities$.group_fields$.map(f$ => capabilities$.projected_field_by_path$.get(qFieldKey$(f$.field$))))
        for (const row$ of structure$.items$.iterate(true)) {
            const group$ = row$[STORE_PATH].group$
            if (!group$) continue
            for (const fieldRow$ of [...group$.group_fields$.items$.iterate(true)]) {
                const field$ = fieldRow$[STORE_PATH].group_field$?.field$
                if (!field$) continue
                const projected$ = capabilities$.projected_field_by_persistent_path$.get(qFieldKey$(field$))
                if (!projected$ || !groupable$.has(projected$)) fieldRow$.delete()
                else field$.path$ = [...projected$.request_path$]
            }
        }
    }

    apply_browser_query_settings_$(overrides$: {appearance$?: BrowserListQueryOverride$; filter$?: BrowserListQueryOverride$; order$?: BrowserListQueryOverride$; group$?: BrowserListGroupingState$}) {
        const settings$ = this.data_path$.settings$?.firstRow ?? this.data_path$.settings$?.addLast({})
        if (!settings$) return false
        let valid$ = true
        const apply$ = <Value$ extends q_filter | q_order | q_conditional_appearance>(
            override$: BrowserListQueryOverride$ | undefined,
            current$: Value$ | undefined,
            type$: typeof q_filter | typeof q_order | typeof q_conditional_appearance,
            repair$: (value$: Value$) => void,
            assign$: (value$: Value$) => void,
            adopt_identity_$ = false,
            restore_missing_$?: () => void,
        ) => {
            if (!override$) {
                restore_missing_$?.()
                return
            }
            if ((!current$?.user_setting_id$ && !adopt_identity_$) ||
                current$?.user_setting_id$ && override$.user_setting_id$ !== current$.user_setting_id$) {
                valid$ = false
                return
            }
            try {
                const value$ = type$.adjust_value$(override$.payload$ as any, this.settings_resolution_root_$()) as Value$
                if (value$.user_setting_id$ !== override$.user_setting_id$) throw new Error("Stored settings node identity changed inside its payload")
                repair$(value$)
                assign$(value$)
                assertDynamicViewSettings$(this.data_path$, this.name$)
            } catch (error$) {
                if (current$) assign$(current$)
                else restore_missing_$?.()
                valid$ = false
                console.warn("Stored Dynamic View settings were not applicable", error$)
            }
        }
        const currentAppearance$ = settings$.conditional_appearance$
        if ((overrides$.appearance$ || currentAppearance$?.user_setting_id$) &&
            currentAppearance$?.view_mode$?.ref_guid_$ !== q_settings_item_view_mode.inaccessible$.ref_guid_$)
            apply$(overrides$.appearance$, settings$.conditional_appearance$, q_conditional_appearance,
                value$ => {
                    const restored$ = value$ as q_conditional_appearance
                    this.map_appearance_paths_$(restored$, false)
                    for (const row$ of [...restored$.items$])
                        if (row$.item$.view_mode$?.ref_guid_$ === q_settings_item_view_mode.inaccessible$.ref_guid_$) row$.delete()
                    for (const row$ of currentAppearance$.items$)
                        if (row$.item$.view_mode$?.ref_guid_$ === q_settings_item_view_mode.inaccessible$.ref_guid_$)
                            restored$.items$.insert(Math.min(row$.getIndex(), restored$.items$.length), {item$: row$.item$})
                },
                value$ => {settings$.conditional_appearance$ = value$ as q_conditional_appearance},
                overrides$.appearance$?.user_setting_id$ === sys_ui_list_options.defaultAppearanceId$,
                () => {if (settings$.conditional_appearance$.user_setting_id$) settings$.conditional_appearance$ =
                    q_conditional_appearance.adjust_value$(this.browser_default_appearance_$?.toJSON("0") as any, this.settings_resolution_root_$())})
        // A stored browser preference cannot unlock a form-owned filter.
        if (!listSettingLocked$(settings$.filter$?.view_mode$)) apply$(overrides$.filter$, settings$.filter$, q_filter,
            value$ => {
                this.repair_browser_filter_$(value$ as q_filter)
                restoreProtectedListFilters$(value$ as q_filter, settings$.filter$)
            }, value$ => settings$.filter$ = value$ as q_filter, overrides$.filter$?.user_setting_id$ === sys_ui_list_options.defaultFilterId$,
            () => {
                if (settings$.filter$?.user_setting_id$) {
                    const base$ = q_filter.adjust_value$(this.browser_default_filter_$?.toJSON("0") as any, this.settings_resolution_root_$())
                    restoreProtectedListFilters$(base$, settings$.filter$)
                    settings$.filter$ = base$
                }
            })
        apply$(overrides$.order$, settings$.order$, q_order,
            value$ => this.repair_browser_order_$(value$ as q_order), value$ => settings$.order$ = value$ as q_order, true,
            () => {if (settings$.order$?.user_setting_id$) settings$.order$ = q_order.adjust_value$({}, this.settings_resolution_root_$())})
        if (overrides$.group$) {
            const originalStructure$ = settings$.structure$
            const originalRepresentation$ = this.representation$
            try {
                const override$ = overrides$.group$.structure$
                if (!override$) settings$.structure$ = q_setting_structure_item_collection.adjust_value$(
                    this.browser_default_grouping_$ ?? {}, this.settings_resolution_root_$())
                else {
                    if (originalStructure$.user_setting_id$ && originalStructure$.user_setting_id$ !== override$.user_setting_id$) {
                        throw new Error("Stored grouping settings node does not match the current settings node")
                    }
                    const value$ = q_setting_structure_item_collection.adjust_value$(override$.payload$ as any,
                        this.settings_resolution_root_$())
                    if (value$.user_setting_id$ !== override$.user_setting_id$) {
                        throw new Error("Stored grouping settings node identity changed inside its payload")
                    }
                    this.repair_browser_group_$(value$)
                    settings$.structure$ = value$
                }
                this.representation$ = overrides$.group$.representation$ === "tree"
                    ? ui_enum_table_representation.tree$ : ui_enum_table_representation.list$
                assertDynamicViewSettings$(this.data_path$, this.name$)
            } catch (error$) {
                settings$.structure$ = originalStructure$
                this.representation$ = originalRepresentation$
                valid$ = false
                console.warn("Stored Dynamic View grouping settings were not applicable", error$)
            }
        }
        delete this.effective_fields_$
        delete this.request_fields_$
        delete this.appearance_plan_$
        delete this.appearance_columns_$
        return valid$
    }
    current_key_$(): FormRowKey$ | undefined {
        const row$ = this.current_row$ as unknown as Row<dynamic_view_stub_row> | undefined
        if (!row$) return
        if (this.branch_tree_$) {
            const payload$ = this.branch_tree_$.node_for_row_$(row$.id)?.payload$
            if (payload$?.kind$ === 2) return this.last_detail_key_$
            if (payload$?.kind$ !== 1 || payload$.key$ === null) return
            return this.last_detail_key_$ = payload$.key$
        }
        return this.last_detail_key_$ = this.row_keys_map_$.get(row$)
    }

    private async apply_opening_row_$(value$: FormRowInput$ | undefined, url$: string | undefined,
        current$: () => boolean): Promise<boolean> {
        const main$ = this.data_path$.main_table$
        const composite$ = main$ ? !(main$.prototype instanceof md_persistent)
            : this.data_path$.key_type$?.ref_guid_$ === q_dynamic_list_key_type.row_key$.ref$.ref_guid_$
        const key$ = url$ !== undefined ? decodeFormRow$(url$, composite$) : isRef$(value$) ? value$.ref_guid_$ : value$
        if (key$ === undefined) throw new Error("The row key is missing")
        if (composite$ !== Array.isArray(key$)) throw new Error("The row key does not match the list key type")
        if (main$?.prototype instanceof md_persistent) {
            if (typeof key$ !== "string") throw new Error("The row key must be a reference GUID")
            strictPersistentGuidForType$(main$ as Md_persistent, key$, "Opening row")
        }
        const initialSeek$ = this.load_state_$ === "idle"
        if (initialSeek$) await this.load_$(key$)
        else await this.load_promise_$
        if (!current$() || this.window_disposed_$) return false
        if (this.branch_tree_$ && !initialSeek$ && main$?.prototype instanceof md_persistent && typeof key$ === "string") {
            const ref$ = getRef$(main$ as Md_persistent, key$)
            await this.queue_branch_reconciliation_$(() => this.reconcile_branch_change_$(ref$, true, false, current$))
        } else if (!initialSeek$) {
            this.window_navigation_revision_$ = (this.window_navigation_revision_$ ?? 0) + 1
            this.window_pending_$ = {kind$: "seek", key$}
            this.cancel_window_timer_$()
            await this.drain_window_$()
        }
        if (!current$() || this.window_disposed_$) return false
        const found$ = JSON.stringify(this.current_key_$()) === JSON.stringify(key$)
        if (!found$ && this.branch_tree_$) {
            const firstId$ = this.window_row_id_$(0)
            this.current_row$ = (firstId$ === undefined ? undefined : this.source_$?.getById(firstId$)) as TreeDataPathRuntimeRow<DataPath$> | undefined
            this.update_$()
        }
        return found$
    }
    private get row_keys_map_$() {
        return this.row_keys_$ ??= new WeakMap<Row<dynamic_view_stub_row>, PreparedDynamicViewRow$["key$"]>()
    }
    get window_controller_$(): TreeWindowController$ { return this }
    get window_generation_$() { return this.search_load_revision_$ ?? 0 }
    async window_settle_$(signal$: AbortSignal): Promise<boolean> {
        const generation$ = this.window_generation_$
        if (signal$.aborted || this.window_disposed_$ || !this.acquisition_visible_$()) return false
        const result$ = await awaitUiInteraction$((async () => {
            await this.branch_disclosure_promise_$
            if (signal$.aborted || this.window_disposed_$ || generation$ !== this.window_generation_$) return false
            await this.drain_window_$()
            return true
        })(), signal$)
        return result$ === true && !signal$.aborted && !this.window_disposed_$ &&
            generation$ === this.window_generation_$ && this.acquisition_visible_$()
    }
    async window_acquire_$(index$: number, signal$: AbortSignal): Promise<number | undefined> {
        if (signal$.aborted || this.window_disposed_$ || !this.acquisition_visible_$() ||
            !Number.isInteger(index$) || index$ < 0 || this.window_navigation_index_$ !== undefined || this.branch_reconciling_$) return
        const generation$ = this.window_generation_$, navigation$ = this.window_navigation_revision_$,
            expansion$ = this.branch_expansion_revision_$
        if (this.window_total_$ !== undefined && index$ >= this.window_total_$) return
        const acquisition$ = {index$, signal$, generation$, navigation$, expansion$}
        this.window_acquisition_$ = acquisition$
        try {
            this.window_viewport_$(index$, this.window_screen_$ ?? 30, true)
            if (!await this.window_settle_$(signal$) || this.window_acquisition_$ !== acquisition$ ||
                this.window_acquisition_index_$ === undefined) return
            return this.window_row_id_$(index$)
        } finally {
            if (this.window_acquisition_$ === acquisition$) delete this.window_acquisition_$
        }
    }
    private get window_acquisition_index_$() {
        const acquisition$ = this.window_acquisition_$
        if (!acquisition$ || acquisition$.signal$.aborted || this.window_disposed_$ || !this.acquisition_visible_$() ||
            acquisition$.generation$ !== this.window_generation_$ ||
            acquisition$.navigation$ !== this.window_navigation_revision_$ ||
            acquisition$.expansion$ !== this.branch_expansion_revision_$) return
        return acquisition$.index$
    }
    get window_hierarchy_$() { return !!this.branch_tree_$ }
    get window_total_$() { return this.branch_initial_revision_$ !== undefined ? undefined : this.branch_tree_$ ? this.branch_tree_$.visible_total_$ : this.window_total_value_$ }
    get window_start_$() { return this.branch_tree_$ ? 0 : this.window_start_value_$ ?? 0 }
    get window_length_$() { return this.branch_initial_revision_$ !== undefined ? 0 : this.branch_tree_$ ? this.branch_tree_$.index$.payload_count$ : this.window_rows_$?.length ?? 0 }
    /** Typed loaded flat interval only; excludes any selected row pinned outside it.
     * Consumers derive secondary views from these rows without fetching or caching a second model.
     */
    get loaded_window_rows_$(): readonly TreeDataPathRuntimeRow<DataPath$>[] {
        if (this.branch_tree_$) throw new Error("Loaded flat rows are unavailable for a hierarchical View")
        const rows$: TreeDataPathRuntimeRow<DataPath$>[] = []
        for (let index$ = this.window_start_$; index$ < this.window_start_$ + this.window_length_$; index$++) {
            const id$ = this.window_row_id_$(index$)
            const row$ = id$ === undefined ? undefined : this.source_$?.getById(id$)
            if (row$) rows$.push(row$ as unknown as TreeDataPathRuntimeRow<DataPath$>)
        }
        return rows$
    }
    get window_scroll_$() {
        // A renderer may still report the previous physical scroll while acquisition awaits data.
        // Keep its exact requested index authoritative until acquisition settles or is superseded.
        const target$ = this.window_acquisition_index_$ ?? this.window_scroll_target_$
        if (target$ === undefined) return
        const total$ = this.window_total_$
        return Math.max(0, total$ === undefined ? target$ : Math.min(target$,
            Math.max(0, total$ - (this.window_view_size_$ ?? this.window_screen_$ ?? 1))))
    }
    get window_navigation_$() { return this.window_navigation_index_$ }

    window_row_id_$(index$: number) {
        if (this.branch_initial_revision_$ !== undefined) return
        if (this.branch_tree_$) return this.branch_tree_$.row_id_at_$(index$)
        return this.window_dirty_$ ? undefined : this.window_rows_$?.[index$ - this.window_start_$]
    }

    window_index_$(rowId$: number) {
        if (this.branch_tree_$) return this.branch_tree_$.row_index_$(rowId$)
        const index$ = this.window_rows_$?.indexOf(rowId$) ?? -1
        return index$ < 0 ? undefined : this.window_start_$ + index$
    }

    window_has_children_$(rowId$: number) { return this.branch_tree_$?.node_for_row_$(rowId$)?.has_children$ }
    window_group_caption_$(rowPath$: object) { return (rowPath$ as Row<dynamic_view_stub_row>).group_caption$ }
    window_is_expanded_$(rowId$: number) { return this.branch_tree_$?.is_expanded_$(rowId$) }
    window_toggle_expansion_$(rowId$: number, expanded$: boolean) {
        const tree$ = this.branch_tree_$
        if (!tree$) return
        const closing$ = tree$.node_for_row_$(rowId$)
        const closingRow$ = closing$ && tree$.row_for_identity_$(closing$.identity$)
        let activateClosing$ = false
        if (!expanded$ && closingRow$) {
            for (let parent$ = this.current_row$?.parentRow; parent$; parent$ = parent$.parentRow) {
                if (parent$ !== closingRow$) continue
                const event$ = {item$: this, cancel$: false}
                this.on_before_row_change$?.(event$)
                if (event$.cancel$) return
                this.current_row$ = closingRow$ as unknown as TreeDataPathRuntimeRow<DataPath$>
                activateClosing$ = true
                break
            }
        }
        const scope$ = tree$.set_expanded_$(rowId$, expanded$)
        this.branch_expansion_revision_$ = (this.branch_expansion_revision_$ ?? 0) + 1
        this.update_$()
        if (activateClosing$ && closing$) {
            const placement$ = tree$.index$.placement_of_identity_$(closing$.identity$)
            if (!placement$) throw new Error("Closing current branch has no sibling placement")
            // The around-anchor is the newly active parent, never its now hidden child.
            const revision$ = this.search_load_revision_$ ?? 0
            const expansionRevision$ = this.branch_expansion_revision_$
            const collapse$ = (async () => {
                try {
                    // Keep the collapsed cached rows visible while the one-row authority check
                    // and its inevitable same-snapshot viewport refill run in sequence.
                    await this.request_branch_window_$({kind$: "refresh"}, revision$,
                        {...placement$, anchor$: closing$.payload$.key$, size$: 1}, undefined, false)
                    if (this.window_disposed_$ || revision$ !== (this.search_load_revision_$ ?? 0) ||
                        expansionRevision$ !== this.branch_expansion_revision_$) return
                    this.cancel_window_timer_$()
                    if (this.window_pending_$?.kind$ === "viewport") delete this.window_pending_$
                    await this.request_branch_window_$({kind$: "viewport"}, revision$, undefined, undefined, false)
                } finally {
                    if (!this.window_disposed_$) this.update_$()
                }
            })()
            this.branch_disclosure_promise_$ = collapse$
            void collapse$.catch(error$ => console.error("Dynamic View branch collapse failed", error$)).finally(() => {
                if (this.branch_disclosure_promise_$ === collapse$) delete this.branch_disclosure_promise_$
            })
        }
        if (scope$ && !tree$.index$.scope_complete_$(scope$)) {
            this.window_pending_$ = {kind$: "expand", scope$}
            void this.drain_window_$().catch(error$ => console.error("Dynamic View branch expansion failed", error$))
        }
    }

    window_take_scroll_$() {
        const target$ = this.window_scroll_$
        delete this.window_scroll_target_$
        return target$
    }

    window_navigate_$(index$: number) {
        const event$ = {item$: this, cancel$: false}
        this.on_before_row_change$?.(event$)
        if (event$.cancel$) return
        index$ = Math.max(0, Math.min(index$, (this.window_total_$ ?? 1) - 1))
        this.window_navigation_index_$ = index$
        this.window_navigation_revision_$ = (this.window_navigation_revision_$ ?? 0) + 1
        this.window_scroll_revision_$ = (this.window_scroll_revision_$ ?? 0) + 1
        this.window_pending_$ = {kind$: "seek", index$}
        const top$ = this.window_view_top_$ ?? 0
        const size$ = this.window_view_size_$ ?? this.window_screen_$ ?? 30
        this.window_scroll_target_$ = index$ < top$ ? index$ : Math.max(top$, index$ + 1 - size$)
        this.cancel_window_timer_$()
        this.update_$()
        void this.drain_window_$().catch(error$ => console.error("Dynamic View navigation failed", error$))
    }

    private cancel_window_timer_$() {
        if (this.window_timer_$ !== undefined) clearTimeout(this.window_timer_$)
        delete this.window_timer_$
    }

    private acquisition_visible_$() {
        if (this.form$.lifetime_signal_$.aborted || !this.form$.layout_states_$.visible$) return false
        for (let item$: sys_ui_f_item | undefined = this; item$;) {
            if (item$.visible$ === false) return false
            const parent$: sys_ui_f_item["parent$"] = item$.parent$
            if (isSubtype$(item$.metadata_$, sys_ui_f_group_page) && parent$ && isSubtype$(parent$.metadata_$, sys_ui_f_group_pages)) {
                if ((parent$ as sys_ui_f_group_pages).effective_visible_page_$() !== (item$ as sys_ui_f_group_page)) return false
            }
            if (isSubtype$(item$.metadata_$, sys_ui_f_group_usual)) {
                const group$ = item$ as sys_ui_f_group_usual
                if (!group$.class_name$ && (
                    group$.behavior$ === ui_enum_usual_group_behavior.collapsible$ && group$.collapsed$ ||
                    group$.behavior$ === ui_enum_usual_group_behavior.pop_up$ && !group$.popup_open_$
                )) return false
            }
            // The root Form$ has no item visibility; RuntimeForm owns that gate.
            item$ = parent$ && parent$ !== this.form$.Form$ ? parent$ as sys_ui_f_item : undefined
        }
        return true
    }

    private defer_acquisition_$(refresh$ = true) {
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return
        if (refresh$) this.deferred_refresh_$ = true
        this.acquisition_revision_$ = (this.acquisition_revision_$ ?? 0) + 1
        invalidateUI()
    }

    private acquisition_allowed_$() {
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return false
        if (this.acquisition_visible_$()) return true
        this.defer_acquisition_$()
        return false
    }

    /** A hidden form skips subscription scans. Every deferred intent gets a fresh
     * revision, including immediate re-hide before the previous consume is scanned. */
    get acquisition_resume_revision_$() {
        return !this.window_disposed_$ && !this.form$.lifetime_signal_$.aborted && this.acquisition_visible_$() &&
            (this.deferred_capabilities_$ || this.deferred_refresh_$ || this.deferred_load_$ || this.window_pending_$)
            ? this.acquisition_revision_$ ?? 0 : 0
    }

    private has_characteristic_columns_$() {
        const view$ = this.data_path$
        const table$ = view$.main_table$
        return !view$.custom_query$ && !!table$ &&
            (table$.prototype instanceof md_catalog || table$.prototype instanceof md_document) &&
            !!(table$ as typeof md_catalog | typeof md_document).characteristic_columns$
    }

    private run_deferred_data_$(): Promise<void> {
        if (!this.acquisition_allowed_$()) return Promise.resolve()
        if (this.deferred_capabilities_$ || this.characteristic_capabilities_request_$) return Promise.resolve()
        const load$ = this.deferred_load_$
        const refresh$ = this.deferred_refresh_$
        const seek$ = this.window_pending_$?.kind$ === "seek" ? this.window_pending_$ : undefined
        delete this.deferred_load_$
        delete this.deferred_refresh_$
        this.initialize_characteristic_kind_control_$()
        const operation$ = (() => {
            if (load$) {
                if (refresh$) {
                    delete this.text_applied_query_signature_$
                    delete this.request_fields_$
                    delete this.appearance_plan_$
                    delete this.appearance_columns_$
                }
                return this.load_$(load$.key$, seek$)
            }
            if (refresh$) return this.refresh_$(seek$).then(() => this.window_pending_$ ? this.drain_window_$() : undefined)
            return this.window_pending_$ ? this.drain_window_$() : Promise.resolve()
        })()
        const revision$ = this.search_load_revision_$
        const branchOperation$ = this.branch_reconcile_promise_$
        return operation$.catch(error$ => {
            if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || revision$ !== this.search_load_revision_$ ||
                branchOperation$ && this.branch_reconcile_promise_$ && this.branch_reconcile_promise_$ !== branchOperation$) return
            this.load_state_$ = "error"
            this.load_error_$ = error$
            if (this.acquisition_visible_$()) this.update_$()
            else invalidateUI()
            this.update_search_additions_$()
            console.error("Dynamic View resumed request failed", error$)
        })
    }

    private resume_acquisition_$() {
        if (!this.acquisition_allowed_$()) return
        const needsCapabilities$ = !!this.deferred_capabilities_$ || !!this.characteristic_capabilities_request_$
        if (!needsCapabilities$) {
            void this.run_deferred_data_$()
            return
        }
        const pendingOp$ = this.load_characteristic_capabilities_$()
        if (!pendingOp$) {
            void this.run_deferred_data_$()
            return
        }
        if (this.capabilities_continuation_$?.capabilities$ === pendingOp$) return
        const revision$ = this.search_load_revision_$
        const branchOperation$ = this.branch_reconcile_promise_$
        const continuation$ = pendingOp$.then(loaded$ => {
            if (this.capabilities_continuation_$?.capabilities$ === pendingOp$) delete this.capabilities_continuation_$
            if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return
            if (loaded$ === false) {
                // Keep pending deferred_load_$/deferred_refresh_$ when superseded; bump revision if no newer capabilities request is in flight.
                if (!this.characteristic_capabilities_request_$ &&
                    (this.deferred_capabilities_$ || this.deferred_load_$ || this.deferred_refresh_$ || this.window_pending_$)) {
                    this.defer_acquisition_$(false)
                }
                return
            }
            if (!this.acquisition_visible_$() || this.deferred_capabilities_$) {
                // Re-hidden (or invalidated again) before capabilities returned: retain deferred data work for the next show.
                if (this.deferred_capabilities_$ || this.deferred_load_$ || this.deferred_refresh_$ || this.window_pending_$) {
                    this.defer_acquisition_$(false)
                }
                return
            }
            this.initialize_characteristic_kind_control_$()
            this.update_$()
            return this.run_deferred_data_$()
        }).catch(error$ => {
            if (this.capabilities_continuation_$?.capabilities$ === pendingOp$) delete this.capabilities_continuation_$
            if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || revision$ !== this.search_load_revision_$ ||
                branchOperation$ && this.branch_reconcile_promise_$ && this.branch_reconcile_promise_$ !== branchOperation$) return
            this.load_state_$ = "error"
            this.load_error_$ = error$
            if (this.acquisition_visible_$()) this.update_$()
            else invalidateUI()
            this.update_search_additions_$()
            console.error("Dynamic View resumed request failed", error$)
        })
        this.capabilities_continuation_$ = {capabilities$: pendingOp$, promise$: continuation$}
    }

    begin_mount_$() {
        const remounted$ = !!this.window_disposed_$
        this.mount_generation_$ = (this.mount_generation_$ ?? 0) + 1
        if (this.form$.lifetime_signal_$.aborted) {
            this.dispose_window_$()
            return false
        }
        this.window_disposed_$ = false
        if (remounted$) this.remount_load_pending_$ = true
        return true
    }

    dispose_window_$() {
        this.mount_generation_$ = (this.mount_generation_$ ?? 0) + 1
        delete this.remount_load_pending_$
        delete this.characteristic_capabilities_request_$
        delete this.capabilities_continuation_$
        delete this.deferred_capabilities_$
        this.characteristic_kind_subscription_$?.()
        delete this.characteristic_kind_subscription_$
        this.form_dispose_$?.()
        delete this.form_dispose_$
        this.acquisition_subscription_$?.()
        delete this.acquisition_subscription_$
        delete this.deferred_refresh_$
        delete this.deferred_load_$
        this.row_subscription_$?.()
        delete this.row_subscription_$
        if (this.form$.row_state_$.controller$?.item$ === this) {
            delete this.form$.row_state_$.controller$
            delete this.form$.row_state_$.applying$
        }
        this.window_disposed_$ = true
        this.search_load_revision_$ = (this.search_load_revision_$ ?? 0) + 1
        this.cancel_window_timer_$()
        delete this.window_pending_$
        delete this.window_navigation_index_$
    }

    private window_needs_load_$() {
        // Acquisition follows an accepted navigation target even before the
        // renderer has applied it to the physical scrollbar.
        const top$ = this.window_scroll_$ ?? this.window_view_top_$ ?? 0
        const screen$ = this.window_screen_$ ?? 30
        if (this.window_failed_top_$ === Math.floor(top$)) return false
        if (this.branch_tree_$) return !!this.branch_tree_$.missing_window_$(top$, screen$, Math.min(1000, 4 * screen$))
        if (this.window_total_$ === undefined || this.window_dirty_$) return false
        const end$ = this.window_start_$ + this.window_length_$
        return this.window_start_$ > 0 && top$ - this.window_start_$ <= 2 * screen$ ||
            end$ < this.window_total_$ && end$ - (Math.ceil(top$) + screen$) <= 2 * screen$ ||
            top$ < this.window_start_$ || Math.min(this.window_total_$, Math.ceil(top$) + screen$) > end$
    }

    window_viewport_$(top$: number, screen$: number, keyboard$ = false) {
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || screen$ <= 0) return
        this.window_view_size_$ = Math.max(1, screen$)
        screen$ = Math.max(1, Math.min(90, Math.ceil(screen$)))
        top$ = Math.max(0, this.window_acquisition_index_$ ?? top$)
        const changed$ = top$ !== this.window_view_top_$ || screen$ !== this.window_screen_$
        this.window_view_top_$ = top$
        this.window_screen_$ = screen$
        if (changed$) this.window_scroll_revision_$ = (this.window_scroll_revision_$ ?? 0) + 1
        if (this.branch_reconciling_$ || this.text_pending_$) return
        if (this.load_state_$ === "idle") {
            // The first portion uses the mounted table's measured body height.
            if (!this.deferred_load_$)
                void this.load_$().catch(error$ => console.error("Dynamic View request failed", error$))
            return
        }
        if (this.window_total_$ === undefined || this.window_dirty_$ || this.window_failed_top_$ === Math.floor(top$)) return
        const needs$ = this.window_needs_load_$()
        if (!keyboard$ && !changed$ && (this.window_timer_$ !== undefined || this.load_promise_$)) return
        this.cancel_window_timer_$()
        if (this.window_pending_$?.kind$ === "viewport") delete this.window_pending_$
        if (!needs$) return
        if (keyboard$) {
            // Continuous key repeats must not postpone prefetch until the cache is exhausted.
            this.window_pending_$ ??= {kind$: "viewport"}
            void this.drain_window_$().catch(error$ => console.error("Dynamic View keyboard prefetch failed", error$))
            return
        }
        // Debounce thumb/wheel motion; the drain serializes all requests for this View.
        this.window_timer_$ = setTimeout(() => {
            delete this.window_timer_$
            this.window_pending_$ ??= {kind$: "viewport"}
            void this.drain_window_$().catch(error$ => console.error("Dynamic View window failed", error$))
        }, 150)
    }
    get search_messages_$(): readonly Sys_ui_operation_message[] {
        if (this.search_validation_error_$) return [{text$: this.search_validation_error_$, level$: "error"}]
        if (this.load_state_$ === "error") return operationErrorMessages$(this.load_error_$, "Dynamic View request failed")
        return this.load_messages_$ ?? []
    }
    get search_error_$() { return this.search_messages_$.map(message$ => message$.text$).join("\n") }
    get search_loading_$() { return this.load_state_$ === "loading" }
    get list_empty_$() { return this.load_state_$ === "ready" && !this.source_$?.firstRow }
    get search_empty_$() {
        return this.list_empty_$ && (this.has_active_search_$() || this.active_filter_rows_$().length > 0)
    }

    get search_fields_$(): readonly DynamicSearchField$[] {
        if (this.search_enabled$ === false) return []
        const columns$ = this.explicit_column_fields_$()
        const mainRoot$ = metadataTypeRoot$(this.data_path$.main_table$ ?? this.form$.form_class_$)
        const root$ = mainRoot$.prototype instanceof md_metadata ? mainRoot$ : metadataTypeRoot$(this.form$.form_class_$)
        const families$ = (type$: DynamicViewEffectiveField$["value_type$"]): DynamicSearchField$["families$"] => {
            if (type$.prototype instanceof md_persistent) return ["reference"]
            if (type$.prototype instanceof md_union) return [...new Set(expandUnionMemberTypes$(type$ as typeof md_union, root$).flatMap(families$))]
            return type$.prototype instanceof md_string ? ["string"] : type$.prototype instanceof md_number ? ["number"]
                : type$.prototype instanceof md_temporal ? ["date"] : type$.prototype instanceof md_boolean ? ["boolean"] : []
        }
        return this.display_fields_$().flatMap((field$, index$) => {
            if (field$.use_restriction$?.condition$ === true || field$.value_role$.prototype instanceof attr_collection_list ||
                [attr_table, attr_tree, attr_type, attr_type_list].some(role$ => field$.value_role$ === role$)) return []
            const matchingColumns$ = this.auto_columns_$?.length ? [this.auto_columns_$[index$]]
                : columns$.filter(column$ => (column$.data_path$ as {[PROXY_PATH]?: readonly string[]})?.[PROXY_PATH]?.[1] === field$.name$)
            if (columns$.length && !matchingColumns$.some(column$ => {
                if (column$.visible$ === false) return false
                for (let parent$ = column$.parent$; parent$ && parent$ as unknown !== this;) {
                    if (!(parent$.metadata_$.prototype instanceof sys_ui_f_group_columns) && parent$.metadata_$ !== sys_ui_f_group_columns) break
                    const group$ = parent$ as sys_ui_f_group_columns
                    if (group$.visible$ === false) return false
                    parent$ = group$.parent$
                }
                return true
            })) return []
            const kinds$ = families$(field$.value_type$)
            return kinds$.length ? [{...field$, resolution_root$: root$, field$: field$.available_field$.field$,
                title$: matchingColumns$.find(column$ => column$?.visible$ !== false)?.title$ || field$.title$, families$: kinds$}] : []
        })
    }

    private initialize_search_$() {
        if (this.search_additions_$) return
        this.search_additions_$ = []
        if (this.search_enabled$ === false) return
        const explicitString$ = this.search_string_representation$ === sys_ui_addon.empty_value_$ ? undefined : this.search_string_representation$
        const explicitControl$ = this.search_control$ === sys_ui_addon.empty_value_$ ? undefined : this.search_control$
        const explicitStatus$ = this.view_status_representation$ === sys_ui_addon.empty_value_$ ? undefined : this.view_status_representation$
        // Parent graph erases row-specific callback types, just as auto columns do.
        const tableParent$ = this as unknown as NonNullable<sys_ui_addon["parent$"]>
        const first$ = this.search_fields_$[0]
        const initialTypes$ = first$ ? searchFieldTypes$(first$) : []
        if (initialTypes$.length === 1) this.search_state_$.quick_type$ = initialTypes$[0]
        if (first$ && !qFieldPathIds$(this.search_state_$.selected$).length) this.search_state_$.selected$ = first$.field$
        let commandBar$ = this.child_items_$.find(item$ => item$.metadata_$ === sys_ui_f_group_command_bar) as sys_ui_f_group_command_bar | undefined
        if (!commandBar$ && this.show_command_bar$ !== false && this.form$.main_field_$ === tableParent$) {
            commandBar$ = this.form$.Form$.child_items_$
                .filter(item$ => item$.metadata_$ === sys_ui_f_group_command_bar)
                .map(item$ => item$ as unknown as sys_ui_f_group_command_bar)
                .find(item$ => item$.command_source$ === this || !item$.command_source$)
        }
        if (!commandBar$ && this.show_command_bar$ !== false) {
            commandBar$ = this.form$.createMaterializedItems_$(sys_ui_f_group_command_bar)[`${this.name$}SearchCommands$`]
            commandBar$.parent$ = tableParent$
            commandBar$.command_source$ = this
        }
        const additions$ = this.form$.createMaterializedItems_$(sys_ui_addon)
        const attach$ = (explicit$: sys_ui_addon | undefined, role$: ui_enum_form_item_addition_type, name$: string, parent$: sys_ui_addon["parent$"]) => {
            const addition$ = explicit$ || additions$[`${this.name$}${name$}$`]
            if (addition$.owner$ && addition$.owner$ !== this) throw new Error("Search addition is already bound to another View")
            addition$.owner$ = this
            if (!explicit$) { addition$.type$ = role$; addition$.parent$ = parent$ }
            else if (addition$.type$ !== role$) throw new Error("Search addition has an incompatible role")
            this.search_additions_$!.push(addition$)
        }
        if (explicitString$ || commandBar$ || this.search_string_location$ === ui_enum_search_string_location.top$ || this.search_string_location$ === ui_enum_search_string_location.bottom$) {
            const outside$ = this.search_string_location$ === ui_enum_search_string_location.top$ || this.search_string_location$ === ui_enum_search_string_location.bottom$
            attach$(explicitString$, ui_enum_form_item_addition_type.search_string_representation$, "SearchString", outside$ ? tableParent$ : commandBar$)
        }
        if (explicitControl$ || commandBar$ && this.search_control_location$ !== ui_enum_search_control_location.none$) {
            attach$(explicitControl$, ui_enum_form_item_addition_type.search_control$, "SearchControl", commandBar$)
        }
        if (explicitStatus$ || this.view_status_location$ !== ui_enum_view_status_location.none$) {
            attach$(explicitStatus$, ui_enum_form_item_addition_type.view_status_representation$, "SearchStatus", tableParent$)
        }
        const statePath$ = this.path$.search_state_$
        if (!statePath$) throw new Error("Dynamic View search state path is unavailable")
        this.form$.use$(statePath$.applied$)(() => {
            // The accepted text response already contains data for this search.
            if (this.text_applied_query_signature_$ === JSON.stringify([this.request_payload_$, this.data_path$.settings$.firstRow?.toJSON("0")])) return
            void this.refresh_$().catch(error$ => console.error("Search request failed", error$))
        })
        this.form$.use$(this.path$.current_row$, statePath$.selected$, statePath$.text$, statePath$.editor$, statePath$.editor_open$, statePath$.editor_text$, statePath$.editor_family$, statePath$.quick_type$, statePath$.editor_type$, statePath$.history$, statePath$.applied$)(() => this.update_search_additions_$())
        this.form$.use$(statePath$.editor$, statePath$.editor_open$, statePath$.editor_text$, statePath$.editor_family$, statePath$.editor_type$)(() => this.update_$())
    }

    private update_search_additions_$() { this.search_additions_$?.forEach(addition$ => addition$.update_$()) }

    search_action_allowed_$() {
        return this.enabled$ !== false && this.visible$ !== false && this.search_enabled$ !== false && this.search_fields_$.length > 0 &&
            !this.form$.lifetime_signal_$.aborted && !this.form$.layout_states_$.blocked$ &&
            !(this.form$.layout_states_$.manager$ as {long_operation_active$?: boolean} | undefined)?.long_operation_active$
    }

    search_editor_host_$() { return this.form$.layout_states_$.element$ || undefined }

    select_search_field_$(path$: readonly number[] | q_field) {
        const key$ = path$ instanceof q_field ? qFieldKey$(path$) : path$.join("/")
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === key$)
        if (!field$) throw new Error("Search column is unavailable")
        if (qFieldKey$(this.search_state_$.selected$) === key$) return
        this.search_state_$.selected$ = field$.field$
        const types$ = searchFieldTypes$(field$)
        this.search_state_$.quick_type$ = types$.length === 1 ? types$[0] : null
        this.set_search_text_$("")
    }

    select_search_type_$(type$: Md_root) {
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(this.search_state_$.selected$))
        if (!field$ || !searchFieldTypes$(field$).includes(type$)) throw new Error("Search value type is unavailable")
        this.search_state_$.quick_type$ = type$
        this.set_search_text_$("")
    }

    set_search_text_$(text$: string, apply$ = true) {
        const state$ = this.search_state_$
        state$.text$ = text$
        if (!apply$) return
        this.search_validation_error_$ = undefined
        try {
            if ([...text$].length > 1000 || text$.split(" ").filter(Boolean).length > 20) throw new Error("Search allows at most 1000 characters and 20 words")
            const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(state$.selected$))
            const type$ = state$.quick_type$
            const nonempty$ = !!text$.trim()
            if (nonempty$ && (!field$ || !type$ || !searchFieldTypes$(field$).includes(type$))) throw new Error("Choose a concrete search value type")
            const value$ = nonempty$ ? parseSearchValue$(text$, type$!) : null
            const typed$ = !!type$ && !(type$.prototype instanceof md_persistent) && (!(type$.prototype instanceof md_string) || field$?.value_type$.prototype instanceof md_union)
            const main$ = this.data_path$?.main_table$
            const wordSearch$ = nonempty$ && type$?.prototype instanceof md_string && isSubtype$(main$, md_persistent) &&
                main$.word_search_$ && this.data_path$.ref$.ref_guid_$ === autoDynamicViewGuid$(main$)
            const next$ = q_search.adjust_value$({...(nonempty$ ? {field$: state$.selected$, text$: text$, quick_value$: typed$ ? value$ : null,
                ...wordSearch$ ? {word_search$: true} : {},
                ...(value$ instanceof Date ? {temporal_mode$: (type$ as typeof md_temporal).mode$.id$} : {})} : {}),
                conditions$: [...state$.applied$.conditions$.iterate()].map(condition$ => condition$.as_input_$())})
            if (JSON.stringify(next$.toJSON("0")) !== JSON.stringify(state$.applied$.toJSON("0"))) state$.applied$ = next$
        } catch (error$) {
            this.search_validation_error_$ = (error$ instanceof Error ? error$.message : String(error$)) + ". The previous search remains applied."
        }
        this.update_search_additions_$()
    }

    open_search_editor_$(condition$?: q_search_condition) {
        const state$ = this.search_state_$
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(condition$?.field$ || state$.selected$))
        if (!field$) return
        state$.editor$ = q_search_condition.adjust_value$(condition$?.as_input_$() || {field$: field$.field$})
        const value$ = condition$?.value$
        const types$ = searchFieldTypes$(field$)
        state$.editor_type$ = condition$?.value_type$ || (types$.length === 1 ? types$[0] : null)
        state$.editor_family$ = condition$ ? (isRef$(value$) ? "reference" : value$ instanceof Date ? "date" : typeof value$)
            : field$.families$[0]
        state$.editor_text$ = condition$ ? typeof value$ === "boolean" ? String(value$) : searchValueText$(value$, state$.editor_type$ || undefined) : ""
        if (!condition$) this.select_search_editor_family_$(state$.editor_family$)
        this.search_editor_opener_$ = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
        this.search_validation_error_$ = undefined
        state$.editor_open$ = true
    }

    close_search_editor_$() {
        this.search_state_$.editor_open$ = false
        if (this.search_editor_opener_$?.isConnected) this.search_editor_opener_$.focus()
        this.search_editor_opener_$ = undefined
    }

    select_search_editor_field_$(path$: readonly number[] | q_field) {
        const key$ = path$ instanceof q_field ? qFieldKey$(path$) : path$.join("/")
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === key$)
        if (!field$) throw new Error("Search column is unavailable")
        this.search_state_$.editor$ = q_search_condition.adjust_value$({field$: field$.field$})
        this.select_search_editor_family_$(field$.families$[0])
    }

    select_search_editor_family_$(family$: string) {
        const state$ = this.search_state_$
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(state$.editor$.field$))
        if (!field$ || !field$.families$.some(kind$ => kind$ === family$ || kind$ === "reference" && family$ === "string")) throw new Error("Search value type is unavailable")
        state$.editor_family$ = family$
        state$.editor_text$ = ""
        const candidates$ = searchFieldTypes$(field$).filter(type$ => searchTypeFamily$(type$) === family$)
        state$.editor_type$ = candidates$.length === 1 ? candidates$[0] : null
        state$.editor$ = q_search_condition.adjust_value$({field$: state$.editor$.field$, method$: family$ === "string" ? q_search_method.begins_with$ : q_search_method.exact$})
        if (family$ === "reference") {
            const type$ = searchFieldTypes$(field$).find(type$ => type$.prototype instanceof md_persistent) as Md_persistent | undefined
            if (!type$) throw new Error("Search reference type is unavailable")
            this.select_search_reference_type_$(type$)
        }
        this.search_validation_error_$ = undefined
    }

    select_search_editor_type_$(type$: Md_root) {
        const state$ = this.search_state_$
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(state$.editor$.field$))
        if (!field$ || !searchFieldTypes$(field$).includes(type$)) throw new Error("Search value type is unavailable")
        this.select_search_editor_family_$(searchTypeFamily$(type$))
        state$.editor_type$ = type$
        if (type$.prototype instanceof md_persistent) this.select_search_reference_type_$(type$ as Md_persistent)
    }

    select_search_reference_type_$(type$: Md_persistent) {
        const state$ = this.search_state_$
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(state$.editor$.field$))
        if (!field$ || !searchFieldTypes$(field$).includes(type$)) throw new Error("Search reference type is unavailable")
        state$.editor_type$ = type$
        state$.editor$ = q_search_condition.adjust_value$({field$: state$.editor$.field$, method$: q_search_method.exact$, value$: sys_any_scalar_ref_union.adjust_value$(type$.empty_value_$), value_type$: type$})
    }

    async choose_search_reference_$(signal$?: AbortSignal) {
        if (signal$?.aborted || !this.search_action_allowed_$()) return
        const state$ = this.search_state_$
        const editor$ = state$.editor$
        const value$: unknown = editor$.value$
        if (!isRef$(value$)) throw new Error("Search reference type is unavailable")
        const type$ = value$.metadata_$ as Md_persistent
        const descriptor$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(editor$.field$))?.source_field$
        const mode$ = effectiveChoiceFoldersAndItems$(undefined, descriptor$, type$)
        try {
            const parameters$ = {choice_folders_and_items$: mode$,
                owner$: this.form$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                view_mode$: ui_enum_form_view_mode.floating$, list_class$: type$, choice_mode$: true,
            }
            const chosen$: unknown = await resolveChoiceForm$(type$, mode$, sys_ui_default_list).open_$(parameters$)
            if (signal$?.aborted || this.form$.lifetime_signal_$.aborted || !state$.editor_open$ || state$.editor$ !== editor$ || chosen$ == null) return
            if (!isRef$(chosen$) || chosen$.metadata_$ !== type$) throw new Error("The choice form returned an incompatible reference")
            if (mode$) {
                const checked$ = await getReferenceChoices$(type$, "", chosen$, [], {choice_folders_and_items$: mode$})
                if (signal$?.aborted || this.form$.lifetime_signal_$.aborted || state$.editor$ !== editor$) return
                if (!checked$.apply$().includes(chosen$)) throw new Error("The selected reference has an unavailable object kind")
            }
            state$.editor$ = q_search_condition.adjust_value$({field$: editor$.field$, method$: q_search_method.exact$, value$: sys_any_scalar_ref_union.adjust_value$(chosen$), value_type$: type$})
        } catch (error$) {
            if (!signal$?.aborted && !this.form$.lifetime_signal_$.aborted && state$.editor_open$ && state$.editor$ === editor$) {
                this.search_validation_error_$ = error$ instanceof Error ? error$.message : String(error$)
                this.update_$()
            }
        }
    }

    apply_search_editor_$() {
        const state$ = this.search_state_$
        try {
            const editor$ = state$.editor$
            const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(editor$.field$))
            if (!field$) throw new Error("Search column is unavailable")
            let value$: q_search_condition["value$"] = state$.editor_text$
            const family$ = state$.editor_family$
            if (!field$.families$.some(f$ => f$ === family$ || f$ === "reference" && family$ === "string")) throw new Error("Search value type is unavailable")
            const type$ = state$.editor_type$
            if (family$ === "reference") {
                value$ = editor$.value$
                if (!isRef$(value$) || !searchFieldTypes$(field$).includes(value$.metadata_$)) throw new Error("Choose a reference from the list")
            } else {
                if (!type$ && family$ !== "string") throw new Error("Choose a concrete search value type")
                value$ = family$ === "string" ? state$.editor_text$ : parseSearchValue$(state$.editor_text$, type$!)
            }
            if (typeof value$ === "string" && value$.length > 1000) throw new Error("Search exceeds 1000 characters")
            this.apply_search_condition_$(q_search_condition.adjust_value$({field$: editor$.field$, method$: family$ === "string" ? editor$.method$ : q_search_method.exact$, value$: value$, value_type$: type$, ...(value$ instanceof Date ? {temporal_mode$: (type$ as typeof md_temporal).mode$.id$} : {})}))
            this.close_search_editor_$()
        } catch (error$) {
            this.search_validation_error_$ = error$ instanceof Error ? error$.message : String(error$)
            this.update_search_additions_$()
            this.update_$()
        }
    }

    apply_search_condition_$(condition$: q_search_condition) {
        const state$ = this.search_state_$
        const key$ = qFieldKey$(condition$.field$)
        const conditions$: q_search_condition[] = [...state$.applied$.conditions$.iterate()].filter(item$ => qFieldKey$(item$.field$) !== key$)
        conditions$.push(condition$)
        state$.applied$ = q_search.adjust_value$({field$: state$.applied$.field$, text$: state$.applied$.text$, word_search$: state$.applied$.word_search$, quick_value$: state$.applied$.quick_value$, temporal_mode$: state$.applied$.temporal_mode$, conditions$: conditions$.map(condition$ => condition$.as_input_$())})
        const history$ = [...state$.history$.iterate()]
        const signature$ = JSON.stringify(condition$.toJSON("0"))
        const fieldHistory$ = history$.filter(item$ => qFieldKey$(item$.field$) === key$ && JSON.stringify(item$.toJSON("0")) !== signature$)
        state$.history$ = q_search_ui_state.adjust_value$({history$: [condition$, ...fieldHistory$.slice(0, 4), ...history$.filter(item$ => qFieldKey$(item$.field$) !== key$)].map(condition$ => condition$.as_input_$())}).history$
        this.search_validation_error_$ = undefined
    }

    remove_search_condition_$(condition$: q_search_condition) {
        const applied$ = this.search_state_$.applied$
        this.search_state_$.applied$ = q_search.adjust_value$({field$: applied$.field$, text$: applied$.text$, word_search$: applied$.word_search$, quick_value$: applied$.quick_value$, temporal_mode$: applied$.temporal_mode$,
            conditions$: [...applied$.conditions$.iterate()].filter(item$ => qFieldKey$(item$.field$) !== qFieldKey$(condition$.field$)).map(condition$ => condition$.as_input_$())})
    }

    private current_search_value_$() {
        const state$ = this.search_state_$
        const field$ = this.search_fields_$.find(field$ => qFieldKey$(field$.field$) === qFieldKey$(state$.selected$))
        const row$ = this.current_data$ as unknown as dynamic_view_stub_row | undefined
        if (!field$ || !row$) return
        const selected$ = this.effective_fields_for_request_$().find(item$ => qFieldKey$(item$.available_field$.field$) === qFieldKey$(field$.field$))
        const value$ = selected$ ? row$[selected$.name$ as DollarKey] : undefined
        if (value$ != null) return {field$, value$}
    }

    get can_search_current_value_$() { return !!this.current_search_value_$() }

    search_current_value_$() {
        const current$ = this.current_search_value_$()
        if (!current$) return
        const {field$, value$} = current$, state$ = this.search_state_$
        const types$ = searchFieldTypes$(field$).filter(type$ => isRef$(value$) ? value$.metadata_$ === type$
            : value$ instanceof Date ? type$.prototype instanceof md_temporal : typeof value$ === "number" ? type$.prototype instanceof md_number
            : typeof value$ === "boolean" ? type$.prototype instanceof md_boolean : type$.prototype instanceof md_string)
        const type$ = types$.length === 1 ? types$[0] : types$.find(type$ => type$ === state$.quick_type$)
        if (!type$ && value$ instanceof Date) { this.search_validation_error_$ = "Choose a concrete search value type"; this.update_search_additions_$(); return }
        this.apply_search_condition_$(q_search_condition.adjust_value$({field$: state$.selected$, method$: q_search_method.exact$, value$: value$ as q_search_condition["value$"], value_type$: type$, ...(value$ instanceof Date ? {temporal_mode$: (type$ as typeof md_temporal).mode$.id$} : {})}))
    }

    cancel_search_$() {
        this.search_state_$.text$ = ""
        this.search_state_$.editor_open$ = false
        this.search_state_$.applied$ = q_search.adjust_value$()
        this.search_validation_error_$ = undefined
    }

    search_key_down_$(event$: KeyboardEvent<HTMLElement>) {
        if (event$.nativeEvent.isComposing || this.search_enabled$ === false) return false
        const key$ = event$.key.toLowerCase()
        const modified$ = event$.ctrlKey || event$.metaKey
        const input$ = this.search_additions_$?.find(addition$ => addition$.type$ === ui_enum_form_item_addition_type.search_string_representation$ && addition$.visible$ !== false && addition$.enabled$ !== false)
        const focus$ = () => {
            const runtime$ = input$ as typeof input$ & {elementRef$?: {current: HTMLElement | null}}
            if (runtime$?.elementRef$?.current?.getClientRects().length) runtime$.elementRef$.current.focus()
            else this.open_search_editor_$()
        }
        if (modified$ && event$.altKey && key$ === "f") this.search_current_value_$()
        else if (event$.altKey && key$ === "f") this.open_search_editor_$()
        else if (modified$ && key$ === "f") focus$()
        else if (modified$ && key$ === "q") this.cancel_search_$()
        else if (!modified$ && !event$.altKey && event$.key.length === 1 && event$.target === event$.currentTarget && this.search_on_input$ !== ui_enum_search_on_input.dont_use$) {
            this.set_search_text_$(event$.key)
            focus$()
        } else return false
        event$.preventDefault(); event$.stopPropagation()
        return true
    }

    private display_field_for_column_$(column$: sys_ui_f_field) {
        const autoIndex$ = this.auto_columns_$?.indexOf(column$) ?? -1
        if (autoIndex$ >= 0) return this.display_fields_$()[autoIndex$]
        const path$ = (column$.data_path$ as {[PROXY_PATH]?: readonly string[]} | undefined)?.[PROXY_PATH]
        return path$?.length === 2 && path$[0] in {row$: 1}
            ? this.display_fields_$().find(field$ => field$.name$ === path$[1])
            : undefined
    }

    get quick_filters_$() {
        const filter$ = this.data_path$?.settings$?.firstRow?.filter$
        if (this.choice_mode$ || this.form$.parameters$.choice_mode$ || listSettingLocked$(filter$?.view_mode$)) return []
        return [...filter$?.items$?.iterate(false) ?? []].flatMap(row$ => {
            const item$ = row$[STORE_PATH].filter_item$
            if (!item$?.use$ || listSettingLocked$(item$.view_mode$) || !item$.user_setting_id$?.startsWith("quick:")) return []
            const key$ = item$.user_setting_id$
            return [{key$, title$: item$.presentation$, clear$: () => this.set_quick_filter_$(key$)}]
        })
    }

    private async set_quick_filter_$(key$: string, condition$?: q_filter_item) {
        const settings$ = this.data_path$.settings$.firstRow ?? this.data_path$.settings$.addLast({})
        const filter$ = settings$.filter$
        if (this.choice_mode$ || this.form$.parameters$.choice_mode$ || listSettingLocked$(filter$.view_mode$)) return
        for (const row$ of filter$.items$.iterate(true))
            if (row$[STORE_PATH].filter_item$?.user_setting_id$ === key$ &&
                listSettingLocked$(row$.filter_item$.view_mode$)) return
        for (const row$ of [...filter$.items$.iterate(false)]) {
            if (row$[STORE_PATH].filter_item$?.user_setting_id$ === key$) row$.delete()
        }
        if (condition$) filter$.items$.addLast({filter_item$: condition$})
        this.update_$()
        await this.refresh_$()
    }

    quick_filter_commands_$(row$: Row<dynamic_view_stub_row>, column$: sys_ui_f_field) {
        if (this.choice_mode$ || this.form$.parameters$.choice_mode$ || listSettingLocked$(this.data_path$.settings$?.firstRow?.filter$?.view_mode$)) return []
        const field$ = this.display_field_for_column_$(column$)
        if (!field$ || this.selection_key_$(row$) === undefined) return []
        const path$ = qFieldKey$(field$.available_field$.field$)
        if (!projectDynamicViewSettings$(this.data_path$).filter_fields$.some(f$ => qFieldKey$(f$.field$) === path$) ||
            field$.value_role$.prototype instanceof attr_collection_list ||
            [attr_type, attr_type_list, attr_tree, attr_table].some(role$ => role$ === field$.value_role$)) return []
        const value$ = row$[field$.name$ as DollarKey]
        const emptyValue$ = field$.value_type$?.empty_value_$
        const empty$ = value$ == null || value$ === "" || isRef$(value$) && value$ === value$.metadata_$.empty_value_$ ||
            value$ instanceof Date && emptyValue$ instanceof Date && value$.getTime() === emptyValue$.getTime()
        if (!(empty$ || isRef$(value$) || value$ instanceof Date || ["boolean", "number", "string"].includes(typeof value$))) return []
        const key$ = "quick:" + (field$.persistent_path$.length ? field$.persistent_path$.join("/") : path$)
        if ([...this.data_path$.settings$?.firstRow?.filter$?.items$.iterate(true) ?? []].some(row$ => row$[STORE_PATH].filter_item$?.user_setting_id$ === key$ && listSettingLocked$(row$.filter_item$.view_mode$))) return []
        const title$ = column$.title$ || field$.title$
        const label$ = empty$ ? title$ + " is empty" : title$ + " = " + dynamicViewValueText$(value$, field$)
        const apply$ = () => this.set_quick_filter_$(key$, q_filter_item.adjust_value$({
            use$: true, user_setting_id$: key$, presentation$: label$, left_value$: {path$: [...field$.path$]},
            comparison_type$: empty$ ? q_comparison.not_filled$ : q_comparison.equal$,
            right_value$: empty$ ? {} : {value$: sys_any_scalar_ref_union.adjust_value$(value$)},
        }, this.settings_resolution_root_$()))
        const options$ = [{key$: "quick-apply", command$: standardObjectCommand$("Filter: " + label$, apply$)}]
        if (this.quick_filters_$.some(chip$ => chip$.key$ === key$))
            options$.push({key$: "quick-clear", command$: standardObjectCommand$("Clear filter", () => this.set_quick_filter_$(key$))})
        return options$
    }

    is_column_sortable_$(column$: sys_ui_f_field) {
        const field$ = this.display_field_for_column_$(column$)
        const order$ = this.data_path$.settings$?.firstRow?.order$
        if (!field$ || !dynamicViewFieldOrderable$(field$) || listSettingLocked$(order$?.view_mode$)) return false
        const key$ = qFieldKey$(field$.available_field$.field$)
        return projectDynamicViewSettings$(this.data_path$).order_fields$.some(option$ => qFieldKey$(option$.field$) === key$) &&
            ![...order$?.items$.iterate(true) ?? []].some(row$ => row$[STORE_PATH].order_item$ && qFieldKey$(row$.order_item$.field$) === key$ && listSettingLocked$(row$.order_item$.view_mode$))
    }

    get_column_sort_state_$(column$: sys_ui_f_field) {
        const field$ = this.display_field_for_column_$(column$)
        if (!field$) return
        const active$ = [...(this.data_path$.settings$?.firstRow?.order$?.items$?.iterate(true) ?? [])]
            .flatMap(row$ => row$[STORE_PATH].order_item$?.use$ ? [row$.order_item$] : [])
        const index$ = active$.findIndex(item$ => qFieldKey$(item$.field$) === qFieldKey$(field$.available_field$.field$))
        if (index$ < 0) return
        return {
            direction$: active$[index$].order_type$?.ref_guid_$ === q_sort_direction.desc$.ref$.ref_guid_$ ? "desc" as const : "asc" as const,
            priority$: index$ + 1,
            levels$: active$.length,
        }
    }

    async sort_by_column_$(column$: sys_ui_f_field, additive$: boolean) {
        const field$ = this.display_field_for_column_$(column$)
        if (!field$ || !dynamicViewFieldOrderable$(field$)) {
            throw new Error(`Dynamic View column ${column$.name$} has no sortable result field`)
        }
        if (!this.is_column_sortable_$(column$)) return
        const settings$ = this.data_path$.settings$?.firstRow ?? this.data_path$.settings$?.addLast({})
        const order$ = settings$.order$ ?? (settings$.order$ = q_order.adjust_value$({}, this.settings_resolution_root_$()))
        order$.user_setting_id$ ||= crypto.randomUUID()
        const rows$ = [...order$.items$.iterate(true)]
        const key$ = qFieldKey$(field$.available_field$.field$)
        const matching$ = rows$.filter(row$ => row$[STORE_PATH].order_item$ && qFieldKey$(row$.order_item$.field$) === key$)
        const current$ = matching$.find(row$ => row$.order_item$.use$)?.order_item$
        const remove$ = current$?.order_type$?.ref_guid_$ === q_sort_direction.desc$.ref$.ref_guid_$
        const direction$ = current$?.order_type$?.ref_guid_$ === q_sort_direction.asc$.ref$.ref_guid_$
            ? q_sort_direction.desc$ : q_sort_direction.asc$
        const directionRef$ = getRef$(q_sort_direction, direction$.ref$.ref_guid_$)
        if (!additive$) {
            const allowed$ = new Set(projectDynamicViewSettings$(this.data_path$).order_fields$.map(field$ => qFieldKey$(field$.field$)))
            let position$ = -1
            for (const [index$, row$] of rows$.entries()) {
                const item$ = row$[STORE_PATH].order_item$
                if (!item$ || listSettingLocked$(item$.view_mode$) || !allowed$.has(qFieldKey$(item$.field$))) continue
                if (position$ < 0) position$ = index$
                row$.delete()
            }
            if (!remove$) order$.items$.insert(position$ < 0 ? order$.items$.length : position$, {order_item$: q_order_item.adjust_value$({
                use$: true,
                field$: field$.available_field$.field$,
                order_type$: directionRef$,
            })})
        } else {
            const target$ = matching$[0]
            if (remove$) {
                for (const row$ of matching$) row$.delete()
            } else if (!target$) {
                order$.items$.addLast({order_item$: q_order_item.adjust_value$({
                    use$: true,
                    field$: field$.available_field$.field$,
                    order_type$: directionRef$,
                })})
            } else {
                target$.order_item$.use$ = true
                target$.order_item$.field$ = field$.available_field$.field$
                target$.order_item$.order_type$ = directionRef$
                for (const duplicate$ of matching$.slice(1)) duplicate$.delete()
            }
        }
        invalidateUI()
        await this.refresh_$()
    }

    private explicit_column_fields_$() {
        const fields$: sys_ui_f_field[] = []
        const automatic$ = new Set(this.auto_columns_$ ?? [])
        const visit$ = (item$: (typeof this.child_items_$)[number]) => {
            if (automatic$.has(item$ as unknown as sys_ui_f_field)) return
            const metadata$ = item$.metadata_$
            if (metadata$ === sys_ui_f_field || metadata$.prototype instanceof sys_ui_f_field) {
                fields$.push(item$ as unknown as sys_ui_f_field)
                return
            }
            if (metadata$ === sys_ui_f_group_columns || metadata$.prototype instanceof sys_ui_f_group_columns) {
                item$.child_items_$.forEach(visit$)
            }
        }
        this.child_items_$.forEach(visit$)
        return fields$
    }

    automatic_group_columns_$() {
        const fields$ = this.display_fields_$()
        if (this.auto_columns_$?.length) return fields$.flatMap((field$, index$) => {
            const column$ = this.auto_columns_$?.[index$]
            return column$ && column$.visible$ !== false
                ? [{...field$, title$: column$.title$ || field$.title$}]
                : []
        })
        const explicitColumns$ = this.explicit_column_fields_$()
        if (!explicitColumns$.length) return fields$
        return fields$.flatMap(field$ => {
            const column$ = explicitColumns$.find(column$ => {
                if ((column$.data_path$ as {[PROXY_PATH]?: readonly string[]})?.[PROXY_PATH]?.[1] !== field$.name$ ||
                    column$.visible$ === false) return false
                for (let parent$ = column$.parent$; parent$ && parent$ as unknown !== this;) {
                    if (!(parent$.metadata_$.prototype instanceof sys_ui_f_group_columns) && parent$.metadata_$ !== sys_ui_f_group_columns) break
                    const group$ = parent$ as sys_ui_f_group_columns
                    if (group$.visible$ === false) return false
                    parent$ = group$.parent$
                }
                return true
            })
            return column$ ? [{...field$, title$: column$.title$ || field$.title$}] : []
        })
    }

    private effective_fields_for_request_$() {
        if (this.request_fields_$) return this.request_fields_$
        const fields$ = this.display_fields_$()
        this.appearance_plan_$ = compileDynamicViewAppearance$(this.data_path$, document)
        const explicitColumns$ = this.explicit_column_fields_$()
        const automaticColumns$ = this.auto_columns_$?.length ? this.auto_columns_$ : undefined
        const visible$ = (column$: sys_ui_f_field) => {
            if (column$.visible$ === false) return false
            for (let parent$ = column$.parent$; parent$ && parent$ as unknown !== this;) {
                if (!(parent$.metadata_$.prototype instanceof sys_ui_f_group_columns) && parent$.metadata_$ !== sys_ui_f_group_columns) break
                const group$ = parent$ as sys_ui_f_group_columns
                if (group$.visible$ === false) return false
                parent$ = group$.parent$
            }
            return true
        }
        const requestedFields$ = !automaticColumns$ && !explicitColumns$.length ? fields$ : fields$.filter((field$, index$) => {
            const columns$ = automaticColumns$ ? [automaticColumns$[index$]] : explicitColumns$.filter(column$ =>
                (column$.data_path$ as {[PROXY_PATH]?: readonly string[]})?.[PROXY_PATH]?.[1] === field$.name$)
            return columns$.some(column$ => column$ && (column$.use_always$ || visible$(column$)))
        })
        const combined$ = new Map(requestedFields$.map(field$ => [qFieldKey$(field$.available_field$.field$), field$]))
        for (const field$ of this.appearance_plan_$.dependencies$) combined$.set(field$.path$.join("/"), field$)
        let capabilities$: ReturnType<typeof projectDynamicViewSettings$> | undefined
        const pictureField$ = (name$: string): DynamicViewEffectiveField$ | undefined => {
            const selected$ = fields$.find(field$ => field$.name$ === name$)
            if (selected$) return selected$
            capabilities$ ??= projectDynamicViewSettings$(this.data_path$)
            for (const [path$, projected$] of capabilities$.projected_field_by_path$) {
                if (projected$.name$ !== name$ || projected$.request_path$.length !== 1) continue
                const available$ = capabilities$.field_by_path$.get(path$)
                if (!available$) continue
                return {available_field$: available$, source_field$: projected$.source_field$,
                    name$: projected$.name$, value_type$: projected$.value_type$, value_role$: projected$.value_role$,
                    path$: projected$.request_path$, persistent_path$: projected$.persistent_path$,
                    title$: available$.title$}
            }
        }
        const picturePath$ = (this.row_picture_data_path$ as {[PROXY_PATH]?: readonly string[]} | undefined)?.[PROXY_PATH]
        const standardPicture$ = !this.row_picture_data_path$ || picturePath$?.length === 2 &&
            picturePath$[0] in {row$: 1} && picturePath$[1] in {default_picture_$: 1}
        if (picturePath$?.length === 2 && picturePath$[0] in {row$: 1} && !standardPicture$) {
            const field$ = pictureField$(picturePath$[1])
            if (field$) combined$.set(field$.path$.join("/"), field$)
        }
        if (standardPicture$ || this.automatic_object_commands$ !== false) {
            for (const name$ of standardPictureFields$(this.data_path$.main_table$ ?? undefined)) {
                const field$ = pictureField$(name$)
                if (field$) combined$.set(field$.path$.join("/"), field$)
            }
        }
        // SUM needs its typed field even when the corresponding column is hidden.
        if (this.report_binding_$) for (const field$ of this.report_measures_$()) {
            combined$.set(qFieldKey$(field$.available_field$.field$), field$)
        }
        return this.request_fields_$ = [...combined$.values()]
    }

    get window_appearance_plan_$() { return this.appearance_plan_$ }

    window_row_appearance_$(read$: (name$: string) => unknown) {
        this.effective_fields_for_request_$()
        const plan$ = this.appearance_plan_$!
        const fields$ = this.display_fields_$()
        const automatic$ = this.auto_columns_$
        let columns$ = this.appearance_columns_$
        if (!columns$ || columns$.plan$ !== plan$ || columns$.fields$ !== fields$ || columns$.automatic$ !== automatic$) {
            columns$ = this.appearance_columns_$ = {plan$, fields$, automatic$,
                auto_index$: new Map(automatic$?.map((column$, index$) => [column$, index$])), columns$: new Map()}
        }
        const rules$ = new Set(plan$.rules$.filter(rule$ => rule$.matches$(read$) === true))
        return (item$: object, _custom$: boolean) => {
            const column$ = item$ as sys_ui_f_field
            const autoIndex$ = columns$.auto_index$.get(column$) ?? -1
            const path$ = (column$.data_path$ as {[PROXY_PATH]?: readonly string[]} | undefined)?.[PROXY_PATH]
            const name$ = autoIndex$ >= 0 ? fields$[autoIndex$]?.name$ : path$?.length === 2 ? path$[1] : undefined
            let entry$ = columns$.columns$.get(item$)
            if (!entry$ || entry$.name$ !== name$ || entry$.automatic$ !== (autoIndex$ >= 0)) {
                const field$ = fields$.find(field$ => field$.name$ === name$)
                const key$ = field$?.path$.join("/")
                entry$ = {name$, automatic$: autoIndex$ >= 0, field$,
                    rules$: key$ === undefined ? [] : plan$.rules$.filter(rule$ => !rule$.targets$ || rule$.targets$.has(key$))}
                columns$.columns$.set(item$, entry$)
            }
            if (!entry$.field$) return undefined
            const active$ = entry$.rules$.filter(rule$ => rules$.has(rule$))
            const className$ = active$.length === 1 ? active$[0].className$ : undefined
            return {className$, css$: className$ ? "" : active$.map(rule$ => rule$.css$).join(";"), default_alignment$: !entry$.automatic$ ? undefined
                : entry$.field$.value_type$.horizontal_align_value_$(read$(entry$.field$.name$)) ?? "left"}
        }
    }

    window_row_value_type_$(path$: object) {
        const parts$ = (path$ as {[PROXY_PATH]?: readonly string[]})?.[PROXY_PATH]
        if (!parts$ || parts$.length !== 2 || !(parts$[0] in {row$: 1})) return undefined
        return this.effective_fields_for_request_$().find(field$ => field$.name$ === parts$[1])?.value_type$
    }

    private display_fields_$() {
        if (this.effective_fields_$) return this.effective_fields_$
        assertDynamicViewSettings$(this.data_path$, this.name$)
        const effectiveFields$ = effectiveDynamicViewSelection$(this.data_path$)
        const explicitColumns$ = this.explicit_column_fields_$()
        if (!explicitColumns$.length) {
            return this.effective_fields_$ = effectiveFields$
                .filter(field$ => !field$.source_field$ || isAutoObjectFieldVisible$(field$.source_field$, false, this.data_path$.main_table$ ?? undefined))
        }

        const fieldsByName$ = new Map(effectiveFields$.map(field$ => [field$.name$, field$]))
        const selectedFields$: DynamicViewEffectiveField$[] = []
        const selectedNames$ = new Set<DollarKey>()
        for (const column$ of explicitColumns$) {
            const path$ = (column$.data_path$ as {[PROXY_PATH]?: readonly string[]} | undefined)?.[PROXY_PATH]
            // TODO M11: compile every reference hop in a multi-segment path into an RLS-aware LEFT JOIN.
            if (!path$ || path$.length !== 2 || !(path$[0] in {row$: 1})) {
                throw new Error(`Dynamic View column ${column$.name$} must have one direct row data path`)
            }
            const name$ = path$[1] as DollarKey
            const field$ = fieldsByName$.get(name$)
            if (!field$) throw new Error(`Dynamic View column ${column$.name$} uses unavailable field ${name$}`)
            if (!column$.title$) column$.title$ = field$.title$
            ;(column$ as typeof column$ & {runtime_value_type_$?: DynamicViewEffectiveField$["value_type$"]}).runtime_value_type_$ = field$.value_type$
            if (selectedNames$.has(name$)) continue
            selectedNames$.add(name$)
            selectedFields$.push(field$)
        }
        return this.effective_fields_$ = selectedFields$
    }

    private initialize_auto_columns_$(reconcile$ = false) {
        if (this.auto_columns_$ && !reconcile$) return
        const explicitColumns$ = this.explicit_column_fields_$()
        if (explicitColumns$.length) {
            this.effective_fields_for_request_$()
            this.auto_columns_$ = []
            return
        }
        const fields$ = this.display_fields_$()
        const main$ = this.data_path$.main_table$
        const debitField$ = this.form$.form_class_$ === sys_ui_default_list && isSubtype$(main$, md_accumulation_register)
            ? main$.fields_$.is_debit$ : undefined
        const previous$ = new Map(this.auto_columns_$?.map(column$ => [column$.name$, column$]))
        const factory$ = this.form$.createMaterializedItems_$(sys_ui_f_field)
        this.auto_columns_$ = fields$.map(field$ => {
            const path$ = field$.path$
            const characteristic$ = field$.available_field$.field$.characteristic_binding$
            const pathName$ = characteristic$ ? field$.name$ : path$.map(id$ => id$ < 0 ? `n${-id$}` : String(id$)).join("_")
            const name$ = `DynamicView${this.name$}AutoColumn${pathName$}$`
            const existing$ = previous$.get(name$)
            const column$ = existing$ ?? factory$[name$]
            previous$.delete(name$)
            if (!existing$) {
                column$.parent$ = this as unknown as NonNullable<typeof column$.parent$>
                column$.settings_identity$ = characteristic$ ? `field:${pathName$}` : `field:${field$.persistent_path$.join(".")}`
                if (field$.source_field$ && this.data_path$.main_table$?.default_hidden_list_fields_$?.().includes(field$.source_field$) ||
                    (characteristic$ && !this.characteristic_kind_scope_$) || field$.name$ in {is_group$: 1, parent$: 1, presentation: 1} ||
                    field$.value_role$ === attr_collection || field$.value_role$.prototype instanceof attr_collection) column$.visible$ = false
            }
            column$.title$ = field$.title$
            const movementSign$ = debitField$ instanceof attr_standard && path$.length === 1 && field$.source_field$ === debitField$
            if (movementSign$) {
                column$.title_location$ = ui_enum_form_item_title_location.none$
                column$.tooltip$ = field$.title$
                column$.width$ = 2
                column$.horizontal_stretch$ = false
                column$.horizontal_align$ = ui_enum_item_horizontal_location.center$
            }
            ;(column$ as typeof column$ & {runtime_value_type_$?: DynamicViewEffectiveField$["value_type$"]}).runtime_value_type_$ = field$.value_type$
            column$.custom_table_cell$ = (use$, row$) => {
                const [value$, ref$] = use$(row$[field$.name$ as DollarKey], row$.ref$)
                if (movementSign$ && typeof value$ === "boolean") {
                    const label$ = value$ ? "Increase" : "Decrease"
                    return <span className={tableStyles.movementSign} data-increase={value$} role="img" aria-label={label$} title={label$}>
                        <Icon icon={value$ ? addIcon : minusIcon} aria-hidden="true"/>
                    </span>
                }
                if (ref$ && value$ instanceof BlobValue$ && field$.source_field$ && field$.path$.length === 1) {
                    const url$ = value$.bind$(ref$.ref_guid_$, field$.source_field$.code$, configurationRequestContext$(ref$.metadata_$)).url$
                    return <span className={blobStyles.thumbnail}><BlobPicture$ url$={url$}/></span>
                }
                return <div className={tableStyles.tableColumnValue}>{dynamicViewValueText$(value$, field$)}</div>
            }
            return column$
        })
        for (const [name$, column$] of previous$) {
            column$.parent$ = undefined
            if (this.form$.items$[name$] === column$) delete this.form$.items$[name$]
        }
    }

    private initialize_source_$() {
        this.source_$ ??= new Tree<dynamic_view_stub_row>(undefined, undefined, () => [
            // Requested rows also contain appearance/picture dependencies that
            // need not have a visible display column.
            ...this.effective_fields_for_request_$().map(field$ => field$.name$),
            keyNames$.ref$, keyNames$.default_picture_$, keyNames$.group_caption$,
        ])
        this.load_state_$ ??= "idle"
    }

    private has_active_search_$(search$ = this.search_state_$?.applied$) {
        if (!search$) return false
        return !!(search$.text$?.trim() || [...search$.conditions$.iterate()].length)
    }

    private branch_execution_$() {
        const mode$ = effectiveDynamicViewMode$(this.data_path$, this.representation$)
        if (mode$ === q_dynamic_view_effective_mode.flat$) return
        if (mode$ === q_dynamic_view_effective_mode.source_tree$ && this.has_active_search_$()) return
        return {mode$: mode$ === q_dynamic_view_effective_mode.source_tree$ ? 1 as const : 2 as const,
            levels$: effectiveDynamicViewGrouping$(this.data_path$).map(level$ => level$.path$)}
    }

    /** A Send stages a complete terminal View and publishes it once, without a recovery query. */
    async send_text_$(command$: q_view_text_command, signal$: AbortSignal,
        current_$: () => boolean = () => true, search$?: q_search): Promise<q_view_text_result | undefined> {
        if (this.text_pending_$ || signal$.aborted || this.window_disposed_$ || !this.acquisition_visible_$()) throw new Error("View is unavailable or busy")
        await this.load_promise_$
        if (signal$.aborted || !current_$()) return
        this.cancel_window_timer_$()
        delete this.window_pending_$
        const view$ = this.data_path$, main$ = view$.main_table$
        const root$ = metadataTypeRoot$(main$ ?? this.form$.form_class_$)
        const fields$ = this.effective_fields_for_request_$()
        const request$ = this.request_payload_$
        const searchCandidate$ = search$?.copy_object_$()
        const settings$ = view$.settings$.firstRow ?? view$.settings$.addLast({})
        const signature$ = JSON.stringify([request$, settings$.toJSON("0")])
        const revision$ = this.search_load_revision_$ ?? 0
        const stale$ = () => signal$.aborted || !current_$() || this.window_disposed_$ || !this.acquisition_visible_$() ||
            revision$ !== (this.search_load_revision_$ ?? 0) || signature$ !== JSON.stringify([this.request_payload_$, settings$.toJSON("0")])
        command$.settings$ = settings$.copy_object_$()
        const branch$ = this.branch_execution_$()
        this.text_pending_$ = true
        try {
            const response$ = await fetchAny<Record<string, unknown>>("runtime/view", {method: "POST", headers: {"Content-Type": "application/json"}, signal: signal$,
                body: JSON.stringify({...request$, [q_dynamic_view_api_req.fields_$.text_command$.code$]: command$.toJSON("0"),
                    ...searchCandidate$ ? {[q_dynamic_view_api_req.fields_$.search$.code$]: searchCandidate$.toJSON("0")} : {},
                    [q_dynamic_view_api_req.fields_$.window$.code$]: q_window_request.adjust_value$({mode$: q_window_mode.first$, size$: 150}).toJSON("0"),
                    ...branch$ ? {[q_dynamic_view_api_req.fields_$.branch$.code$]: {"1": branch$.mode$, "2": branch$.levels$, "3": branch$.mode$ === 1 ? null : []}} : {}})},
                configurationRequestContext$(main$ ?? this.form$.form_class_$))
            if (stale$()) return
            if (response$.ok !== 1) throw operationResponseError$(response$, "View text request failed")
            const {ok: _ok$, msg: _msg$, configuration_version: _version$, ...body$} = response$
            const resultWire$ = body$[q_dynamic_view_api_res.fields_$.text_result$.code$]
            const result$ = resultWire$ === undefined ? undefined : decodeViewTextResult$(resultWire$, command$.operation_id$, command$.revision$)
            delete body$[q_dynamic_view_api_res.fields_$.text_result$.code$]
            if (result$ && result$.outcome$ !== q_view_text_outcome.applied$) {
                if (Object.keys(body$).length) throw new Error("A non-applied text result must contain no View data or settings")
                return result$
            }
            const settingsWire$ = body$[q_dynamic_view_api_res.fields_$.effective_settings$.code$]
            if (result$ && settingsWire$ === undefined) throw new Error("Accepted View settings are missing")
            const accepted$ = result$ ? prepareViewTextSettings$(settingsWire$, root$) : settings$.copy_object_$()
            delete body$[q_dynamic_view_api_res.fields_$.effective_settings$.code$]
            const candidate$ = view$.copy_object_$()
            candidate$.settings$.clear(); candidate$.settings$.addLast(accepted$.toJSON() as Partial<typeof accepted$>)
            assertDynamicViewSettings$(candidate$, "View text candidate")
            const appearance$ = compileDynamicViewAppearance$(candidate$, document)
            if (appearance$.dependencies$.some(field$ => !fields$.some(current$ => JSON.stringify(current$.path$) === JSON.stringify(field$.path$))))
                throw new Error("Accepted appearance needs an unrequested field")
            const mode$ = effectiveDynamicViewMode$(candidate$, this.representation$)
            const levels$ = effectiveDynamicViewGrouping$(candidate$).map(level$ => level$.path$)
            const activeSearch$ = this.has_active_search_$(searchCandidate$ ?? this.search_state_$?.applied$)
            const execution$ = mode$ === q_dynamic_view_effective_mode.flat$ ||
                (mode$ === q_dynamic_view_effective_mode.source_tree$ && activeSearch$) ? undefined :
                {mode$: mode$ === q_dynamic_view_effective_mode.source_tree$ ? 1 as const : 2 as const, levels$}
            const report$ = this.report_binding_$ && this.take_report_$(body$, fields$)
            const refs$ = body$[q_dynamic_view_api_res.fields_$.refs$.code$]
            if (!Array.isArray(refs$)) throw new Error("Accepted View references are missing")
            const presentations$ = prepareReferencePresentations$(refs$ as Q_dynamic_view_api_ref[], root$, "View text")
            const stagedSource$ = new Tree<dynamic_view_stub_row>(undefined, undefined, () => [...fields$.map(field$ => field$.name$), keyNames$.ref$, keyNames$.default_picture_$, keyNames$.group_caption$])
            const keys$ = new WeakMap<Row<dynamic_view_stub_row>, PreparedDynamicViewRow$["key$"]>()
            let tree$: typeof this.branch_tree_$; let scopes$: typeof this.branch_scopes_$; let start$ = 0; let total$ = 0; let ids$: number[] = []
            if (execution$) {
                const decoded$ = decodeDynamicViewBranchWindow$(body$, {mode$: execution$.mode$, scope$: execution$.mode$ === 1 ? null : [], levels$: execution$.levels$,
                    projection_count$: fields$.length, max_rows$: 150, snapshot$: command$.operation_id$,
                    validate_detail_key_$: key$ => { if (main$?.prototype instanceof md_persistent) strictPersistentGuidForType$(main$ as Md_persistent, key$, "View text detail") }})
                const realRows$: Q_dynamic_view_api_data_row[] = decoded$.rows$.flatMap(node$ => node$.payload$.kind$ === 1 ? [[0, node$.payload$.key$!, ...node$.payload$.values$]] : [])
                const prepared$ = prepareDynamicViewRows$(realRows$, fields$, presentations$.refs_by_guid$, "View text", root$, !!main$ && main$.prototype instanceof md_persistent)
                let index$ = 0
                const nodes$ = decoded$.rows$.map(node$ => {
                    const row$: dynamic_view_stub_row = {group_caption$: node$.payload$.kind$ === 2 ? node$.payload$.caption$?.trim() ? node$.payload$.caption$ : "(Empty)" : undefined}
                    if (node$.payload$.kind$ === 1) {
                        const detail$ = prepared$[index$++]
                        fields$.forEach((field$, index$) => row$[field$.name$ as DollarKey] = detail$.values$[index$])
                        row$.ref$ = detail$.ref$
                        row$.default_picture_$ = standardRowPictureIndex$(row$, detail$.ref$?.metadata_$)
                    }
                    return {...node$, payload$: {kind$: node$.payload$.kind$, key$: node$.payload$.key$, row_data$: row$} satisfies PreparedDynamicViewBranchPayload$}
                })
                const scope$ = execution$.mode$ === 1 ? dynamicViewSourceScopeIdentity$(null) : dynamicViewGroupScopeIdentity$([])
                tree$ = new DynamicViewBranchTree$(stagedSource$, scope$, 1000, payload$ => payload$.row_data$,
                    (row$, payload$) => {for (const [name$, value$] of Object.entries(payload$.row_data$)) row$.set(name$ as DollarKey, value$)}, 0)
                if (!tree$.replace_window_$({...decoded$, rows$: nodes$, retained$: undefined}, tree$.generation$)) throw new Error("Accepted branch window was refused")
                scopes$ = new Map([[scope$, execution$.mode$ === 1 ? null : []]])
                for (const node$ of nodes$) if (node$.children_scope$) scopes$.set(node$.children_scope$, node$.payload$.key$ as Q_dynamic_view_api_branch_request["3"])
                total$ = tree$.visible_total_$ ?? 0
            } else {
                const raw$ = body$[q_dynamic_view_api_res.fields_$.window$.code$] as Record<string, unknown> | undefined
                if (!raw$ || Object.keys(raw$).length !== 4 || !["1","2","3","4"].every(key$ => key$ in raw$) ||
                    !Number.isSafeInteger(raw$["1"]) || !Number.isSafeInteger(raw$["2"]) || Number(raw$["1"]) < 0 || Number(raw$["2"]) < 0 ||
                    typeof raw$["3"] !== "boolean" || !Number.isSafeInteger(raw$["4"]) || Number(raw$["4"]) < -1 || raw$["3"] !== (Number(raw$["4"]) >= 0)) throw new Error("Invalid accepted View window")
                delete body$[q_dynamic_view_api_res.fields_$.window$.code$]
                const decoded$ = decodeDynamicViewResponse$(body$, main$, fields$, !main$ || !(main$.prototype instanceof md_persistent))
                if (decoded$.data$.length > 150 || decoded$.data$.some(row$ => row$[0] !== 0)) throw new Error("Invalid accepted View rows")
                const prepared$ = prepareDynamicViewRows$(decoded$.data$, fields$, presentations$.refs_by_guid$, "View text", root$, !!main$ && main$.prototype instanceof md_persistent)
                reconcileDynamicViewRows$(stagedSource$, prepared$, fields$, new Map(), keys$)
                ids$ = [...stagedSource$.iterate()].map(row$ => row$.id)
                start$ = Number(raw$["1"]); total$ = start$ + prepared$.length + Number(raw$["2"])
                if (!Number.isSafeInteger(total$) || total$ > 2147483647 || report$ && report$.count$ !== total$)
                    throw new Error("Invalid accepted View range")
            }
            const rowsByGuid$ = execution$ ? undefined : dynamicViewSourceRows$(stagedSource$, keys$)
            const messages$ = decodeOperationMessages$(response$)
            if (stale$()) return
            // Every possible decode/materialization error is above this commit boundary.
            applyPreparedReferencePresentations$(presentations$)
            if (result$) {
                settings$.filter$ = accepted$.filter$; settings$.order$ = accepted$.order$;
                settings$.structure$ = accepted$.structure$; settings$.conditional_appearance$ = accepted$.conditional_appearance$
            }
            if (searchCandidate$) {
                this.search_state_$.text$ = searchCandidate$.text$ ?? ""
                this.search_state_$.editor_open$ = false
                this.search_state_$.applied$ = searchCandidate$
                this.search_validation_error_$ = undefined
            }
            this.source_$ = stagedSource$; this.row_keys_$ = keys$; this.current_row$ = undefined
            if (this.selected_rows$?.length) this.selected_rows$ = []
            this.branch_tree_$ = tree$; this.branch_scopes_$ = scopes$
            this.branch_structure_signature_$ = execution$ ? JSON.stringify([execution$, this.initial_tree_view_level$ ?? 0]) : undefined
            this.branch_query_signature_$ = execution$ ? this.qualifying_query_signature_$() : undefined
            this.window_rows_$ = ids$; this.window_rows_by_guid_$ = rowsByGuid$
            this.window_start_value_$ = start$; this.window_total_value_$ = total$
            this.search_load_revision_$ = revision$ + 1; this.window_dirty_$ = false; this.window_scroll_target_$ = 0; this.window_view_top_$ = 0
            this.appearance_plan_$ = appearance$; delete this.appearance_columns_$; delete this.load_error_$; delete this.window_failed_top_$
            this.load_messages_$ = messages$; this.load_state_$ = "ready"
            if (report$) this.report_binding_$!.update$({...report$, selection$: this.report_caption_$()})
            this.text_applied_query_signature_$ = JSON.stringify([this.request_payload_$, settings$.toJSON("0")])
            this.save_browser_settings_$?.(); this.update_$()
            return result$
        } finally { this.text_pending_$ = false }
    }

    private reconcile_selection_query_$() {
        const signature$ = this.qualifying_query_signature_$()
        if (this.selected_rows$?.length && this.selection_query_$ !== signature$) this.selected_rows$ = []
        this.selection_query_$ = signature$
    }

    private qualifying_query_signature_$() {
        const request$ = this.request_payload_$
        return JSON.stringify([
            request$[String(q_dynamic_view_api_req.fields_$.filter$.code$)],
            request$[String(q_dynamic_view_api_req.fields_$.search$.code$)],
            request$[String(q_dynamic_view_api_req.fields_$.parameters$.code$)],
            request$[String(q_dynamic_view_api_req.fields_$.characteristic_kind$.code$)],
            request$[String(q_dynamic_view_api_req.fields_$.characteristic_filters$.code$)],
        ])
    }

    load_$(openingKey$?: FormRowKey$, pendingSeek$?: typeof this.window_pending_$): Promise<void> {
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return Promise.resolve()
        if (!this.acquisition_visible_$() || this.deferred_capabilities_$ || this.characteristic_capabilities_request_$) {
            this.deferred_load_$ = {key$: openingKey$}
            if (openingKey$ !== undefined) this.window_pending_$ = {kind$: "seek", key$: openingKey$}
            else if (this.window_pending_$?.kind$ === "seek") delete this.window_pending_$
            this.defer_acquisition_$(false)
            return Promise.resolve()
        }
        delete this.deferred_load_$
        delete this.deferred_refresh_$
        this.search_load_revision_$ = (this.search_load_revision_$ ?? 0) + 1
        delete this.window_navigation_index_$
        this.window_dirty_$ = true
        delete this.window_failed_top_$
        this.cancel_window_timer_$()
        this.reconcile_selection_query_$()
        this.report_binding_$?.update$("loading")
        const branch$ = this.branch_execution_$()
        delete this.branch_initial_revision_$
        if (branch$) {
            this.initialize_source_$()
            this.branch_tree_$?.reset_$()
            const rootScope$ = branch$.mode$ === 1
                ? dynamicViewSourceScopeIdentity$(null) : dynamicViewGroupScopeIdentity$([])
            this.branch_tree_$ = new DynamicViewBranchTree$(this.source_$!, rootScope$, 1000,
                payload$ => payload$.row_data$,
                (row$, payload$) => {
                    for (const [name$, value$] of Object.entries(payload$.row_data$))
                        if (row$[name$ as DollarKey] !== value$) row$.set(name$, value$)
                }, this.initial_tree_view_level$ ?? 0)
            this.branch_scopes_$ = new Map([[rootScope$, branch$.mode$ === 1 ? null : []]])
            this.branch_structure_signature_$ = JSON.stringify([branch$, this.initial_tree_view_level$ ?? 0])
            this.branch_query_signature_$ = this.qualifying_query_signature_$()
            this.branch_response_sequence_$ = 0
            this.window_total_value_$ = undefined
        } else if (this.branch_tree_$) {
            this.branch_tree_$.reset_$()
            delete this.branch_tree_$
            delete this.branch_scopes_$
            this.window_total_value_$ = undefined
        }
        if (pendingSeek$) this.window_pending_$ = pendingSeek$
        else if (openingKey$ !== undefined) {
            this.window_navigation_revision_$ = (this.window_navigation_revision_$ ?? 0) + 1
            this.window_pending_$ = {kind$: "seek", key$: openingKey$}
        } else this.window_pending_$ = {kind$: "refresh"}
        return this.drain_window_$()
    }

    private drain_window_$(): Promise<void> {
        if (this.load_promise_$) return this.load_promise_$
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return Promise.resolve()
        if (!this.acquisition_visible_$()) {
            this.defer_acquisition_$(false)
            return Promise.resolve()
        }
        this.load_state_$ = "loading"
        delete this.load_error_$
        delete this.load_messages_$
        this.update_$()
        this.update_search_additions_$()
        const run$ = async () => {
            while (this.window_pending_$ && !this.window_disposed_$ && !this.form$.lifetime_signal_$.aborted) {
                if (!this.acquisition_visible_$()) {
                    this.defer_acquisition_$(false)
                    break
                }
                const intent$ = this.window_pending_$
                delete this.window_pending_$
                // A completed portion may already satisfy the latest queued movement.
                if (intent$.kind$ === "viewport" && !this.window_needs_load_$()) continue
                if (intent$.kind$ === "seek" && intent$.index$ !== undefined) {
                    const index$ = Math.min(intent$.index$, Math.max(0, (this.window_total_$ ?? 1) - 1))
                    const rowId$ = this.window_row_id_$(index$)
                    const row$ = rowId$ === undefined ? undefined : this.source_$?.getById(rowId$)
                    if (row$) {
                        delete this.window_navigation_index_$
                        this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
                        this.update_$()
                        continue
                    }
                }
                const revision$ = this.search_load_revision_$ ?? 0
                try { await this.request_window_$(intent$, revision$) }
                catch (error$) {
                    if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || revision$ !== this.search_load_revision_$ || this.window_pending_$) continue
                    throw error$
                }
            }
        }
        const load$ = run$().then(() => {
            if (!this.window_disposed_$ && !this.form$.lifetime_signal_$.aborted) this.load_state_$ = "ready"
        }).catch(error$ => {
            if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return
            this.load_state_$ = "error"
            delete this.window_navigation_index_$
            this.load_error_$ = error$
            this.report_binding_$?.update$("failed")
            this.window_failed_top_$ = Math.floor(this.window_view_top_$ ?? 0)
            throw error$
        }).finally(() => {
            if (this.load_promise_$ === load$) delete this.load_promise_$
            if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return
            this.update_$()
            this.update_search_additions_$()
            // A producer may queue work after run$ has drained but before this completion.
            // Keep that continuation in the caller's refresh/notification promise.
            if (this.window_pending_$ && this.acquisition_visible_$()) return this.drain_window_$()
        })
        this.load_promise_$ = load$
        return load$
    }

    refresh_$(pendingSeek$?: typeof this.window_pending_$): Promise<void> {
        if (!this.acquisition_allowed_$()) return Promise.resolve()
        if (this.deferred_capabilities_$ || this.characteristic_capabilities_request_$) {
            this.defer_acquisition_$(true)
            return Promise.resolve()
        }
        delete this.text_applied_query_signature_$
        delete this.deferred_refresh_$
        if (!this.applying_list_options_$) this.save_browser_settings_$?.()
        delete this.request_fields_$
        delete this.appearance_plan_$
        delete this.appearance_columns_$
        const branch$ = this.branch_tree_$ || this.start_grouping_at_root_$ ? this.branch_execution_$() : undefined
        const sameStructure$ = this.branch_tree_$ && this.branch_structure_signature_$ ===
            JSON.stringify([branch$, this.initial_tree_view_level$ ?? 0])
        if (sameStructure$ &&
            this.branch_query_signature_$ === this.qualifying_query_signature_$()) {
            const revision$ = this.search_load_revision_$
            const operation$ = this.queue_branch_reconciliation_$(async () => {
                await this.reconcile_branch_change_$(this.current_row$?.ref$, false, true)
                if (this.window_disposed_$ || revision$ !== this.search_load_revision_$ || this.branch_reconcile_promise_$ !== operation$) return
                this.load_state_$ = "ready"
                delete this.load_error_$
                if (this.acquisition_visible_$()) {
                    this.update_$()
                    this.update_search_additions_$()
                } else invalidateUI()
            })
            return operation$
        }
        if (this.start_grouping_at_root_$ && branch$?.mode$ === 2 && !sameStructure$ && !pendingSeek$) {
            delete this.last_detail_key_$
            this.window_scroll_target_$ = this.window_view_top_$ = 0
            return this.load_$()
        }
        // A changed qualifying query can remove an old group prefix or source parent.
        // Reopen from the selected complete key and its currently qualified ancestors,
        // rather than asking the server to refresh stale sibling scopes.
        return this.load_$(this.current_key_$(), pendingSeek$)
    }

    private branch_expansion_request_$(): Pick<Q_dynamic_view_api_branch_request, "5" | "6"> {
        const index$ = this.branch_tree_$!.index$
        // Identities are canonical typed JSON keys produced by the branch decoder.
        const rows$: NonNullable<Q_dynamic_view_api_branch_request["5"]> = index$.expansion_rows$.map(identity$ =>
            JSON.parse(identity$.slice(2)))
        const level$ = index$.initial_tree_view_level$
        if (level$ !== 0 && level$ !== 1 && level$ !== -1) throw new Error("Invalid initial tree view level")
        return {"5": rows$, "6": level$}
    }

    get request_payload_$(): Record<string, unknown> {
        const dynamicView$ = this.data_path$
        const fields$ = this.effective_fields_for_request_$()
        const settings$ = [...(dynamicView$.settings$?.iterate(true) ?? [])][0]
        const parameterValues$: [string, unknown][] = []
        const parameterNames$ = new Set<string>()
        for (const parameter$ of dynamicView$.parameters$?.items$?.iterate(true) ?? []) {
            if (!parameter$.use$) continue
            const name$ = parameter$.parameter$?.name$
            if (!name$ || parameterNames$.has(name$)) {
                throw new Error(`Dynamic View parameter has an absent or duplicate name: ${name$ || "<empty>"}`)
            }
            parameterNames$.add(name$)
            const declaration$ = [...(dynamicView$.data_parameters$ ?? [])].find(item$ => item$.name$ === name$)
            const declaredType$ = declaration$?.value_type$
            const wireValue$ = (value: q_parameter_value["value$"]) => customQueryParameterWire$(declaredType$, value)
            const value$ = declaration$?.value_list_allowed$
                ? {kind: "list", value: [...parameter$.value_list$].map(row => wireValue$(row.value$))}
                : declaredType$ === sys_register_boundary
                    ? {kind: "boundary", value: q_parameter_value.fields_$.boundary_value$.valueToJSON$(parameter$.boundary_value$, "0")}
                    : declaredType$ === sys_accounting_boundary
                        ? {kind: "boundary", value: q_parameter_value.fields_$.accounting_boundary_value$.valueToJSON$(parameter$.accounting_boundary_value$, "0")}
                        : declaredType$ === sys_register_document_position
                            ? {kind: "position", value: q_parameter_value.fields_$.position_value$.valueToJSON$(parameter$.position_value$, "0")}
                            : declaredType$ === sys_accounting_position
                                ? {kind: "position", value: q_parameter_value.fields_$.accounting_position_value$.valueToJSON$(parameter$.accounting_position_value$, "0")}
                    : declaredType$ === q_filter
                        ? {kind: "source_filter", value: q_parameter_value.fields_$.source_filter_value$.valueToJSON$(parameter$.source_filter_value$, "0")}
                        : declaredType$ === q_register_turnover_periodicity
                            ? {kind: "periodicity", value: parameter$.periodicity_value$?.ref_guid_$}
                        : wireValue$(parameter$.value$)
            if (value$ === undefined || value$ === null) throw new Error(`Dynamic View parameter ${name$} has no value`)
            parameterValues$.push([name$, value$])
        }
        // Materializing an empty order collection while drawing column headers must preserve the request identity.
        const order$ = {...q_dynamic_view_api_req.fields_$.order$.valueToJSON$(settings$?.order$, "0") as Record<string, unknown>}
        const itemsKey$ = String(q_order.fields_$.items$.code$)
        const filter$ = {...q_dynamic_view_api_req.fields_$.filter$.valueToJSON$(settings$?.filter$, "0") as Record<string, unknown>}
        if (this.required_filter_$) {
            const key$ = String(q_filter.fields_$.items$.code$)
            // Appending at the root preserves parent IDs in the user's nested filters.
            filter$[key$] = [...(filter$[key$] as unknown[] ?? []), ...(this.required_filter_$[key$] as unknown[])]
        }
        const rules$ = order$[itemsKey$]
        if (Array.isArray(rules$) && rules$.length === 0) delete order$[itemsKey$]
        const scope$ = hierarchyChoiceWire$(this.reference_choice_$ ?? {})
        return {
            ...this.report_binding_$ ? {
                [q_dynamic_view_api_req.fields_$.report$.code$]: [false, ...this.report_projection_$(fields$).flags$],
            } : {},
            ...Object.keys(scope$).length ? {[q_dynamic_view_api_req.fields_$.folder_choice$.code$]: scope$} : {},
            [String(q_dynamic_view_api_req.fields_$.view$.code$)]:
                q_dynamic_view_api_req.fields_$.view$.valueToJSON$(dynamicView$.ref$, "0"),
            [String(q_dynamic_view_api_req.fields_$.columns$.code$)]: fields$.map(field$ => qFieldQueryPath$(field$.available_field$.field$)),
            [String(q_dynamic_view_api_req.fields_$.filter$.code$)]:
                filter$,
            [String(q_dynamic_view_api_req.fields_$.order$.code$)]:
                order$,
            [String(q_dynamic_view_api_req.fields_$.search$.code$)]:
                q_dynamic_view_api_req.fields_$.search$.valueToJSON$(this.search_state_$.applied$, "0") ?? {},
            ...this.active_characteristic_kind_$ ? {
                [String(q_dynamic_view_api_req.fields_$.characteristic_kind$.code$)]: this.active_characteristic_kind_$,
            } : {},
            ...this.active_characteristic_filters_$ ? {
                [String(q_dynamic_view_api_req.fields_$.characteristic_filters$.code$)]: this.active_characteristic_filters_$,
            } : {},
            ...parameterValues$.length ? {
                [String(q_dynamic_view_api_req.fields_$.parameters$.code$)]: parameterValues$,
            } : {},
        }
    }

    private cached_row_by_guid_$(guid$: string) {
        if (this.window_rows_by_guid_$) return this.window_rows_by_guid_$.get(JSON.stringify(guid$))
        for (const row$ of this.source_$?.iterate(true) ?? []) {
            if (row$.ref$?.ref_guid_$ === guid$) return row$
        }
    }

    async notify_changed_$(change$: DataChange$): Promise<void> {
        if (this.update_on_data_change$ === ui_enum_update_on_data_change.dont_update$) return
        const changedType$ = typeof change$ === "function" ? change$ : change$.metadata_$
        if (this.data_path$.main_table$ !== changedType$ && this.data_path$.register_source$ !== changedType$) return
        if (!this.acquisition_allowed_$()) return
        try {
            if (this.branch_tree_$ && isRef$(change$) && this.data_path$.main_table$ === changedType$) {
                await this.queue_branch_reconciliation_$(() => this.reconcile_branch_change_$(change$))
            } else await this.refresh_$()
        } catch (error$) {
            const message$ = error$ instanceof Error ? error$.message : String(error$)
            void Promise.resolve().then(() => doQueryBox$(
                `Data was saved, but Dynamic View ${this.title$ || this.name$} could not refresh. Use Refresh to retry.\n\n${message$}`,
                ui_enum_question_dialog_mode.ok$, 0, undefined, "Dynamic View update warning", undefined,
                {owner$: this.form$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, view_mode$: ui_enum_form_view_mode.floating$},
            )).catch(dialogError$ => console.error("Dynamic View warning failed", dialogError$))
        }
    }

    private queue_branch_reconciliation_$(work$: () => Promise<void>): Promise<void> {
        // Refresh, positioning a new row and a route seek share the tree's expansion state.
        const previous$ = this.branch_reconcile_promise_$ ?? Promise.resolve()
        const operation$ = previous$.then(work$, work$).finally(() => {
            if (this.branch_reconcile_promise_$ === operation$) delete this.branch_reconcile_promise_$
        })
        this.branch_reconcile_promise_$ = operation$
        return operation$
    }

    private async reconcile_branch_change_$(ref$: Ref<md_persistent> | undefined, selectNew$ = false, refreshAll$ = false,
        accept$: () => boolean = () => true): Promise<void> {
        if (!this.acquisition_allowed_$()) return
        const tree$ = this.branch_tree_$
        const scopes$ = this.branch_scopes_$
        const execution$ = this.branch_execution_$()
        const mainTable$ = this.data_path$.main_table$
        if (!tree$ || !scopes$ || !execution$ || this.window_disposed_$) return
        const revision$ = this.search_load_revision_$ ?? 0
        const signature$ = JSON.stringify([this.request_payload_$, execution$])
        let expansionRevision$ = this.branch_expansion_revision_$ ?? 0
        const stale$ = () => !accept$() || !this.acquisition_allowed_$() || this.branch_tree_$ !== tree$ ||
            expansionRevision$ !== (this.branch_expansion_revision_$ ?? 0) ||
            revision$ !== (this.search_load_revision_$ ?? 0) ||
            signature$ !== JSON.stringify([this.request_payload_$, this.branch_execution_$()])
        this.branch_reconciling_$ = true
        try {
            await this.load_promise_$?.catch(() => undefined)
            if (stale$()) return
            if (!mainTable$) {
                const currentIdentity$ = this.current_row$ && tree$.row_identity_$(this.current_row$.id)
                const currentNode$ = this.current_row$ && tree$.node_for_row_$(this.current_row$.id)
                await this.refresh_open_branches_$(revision$, currentNode$?.payload$.kind$ === 1 ? currentNode$.payload$.key$ : undefined)
                if (stale$()) return
                this.current_row$ = (currentIdentity$ ? tree$.row_for_identity_$(currentIdentity$) : undefined) as
                    TreeDataPathRuntimeRow<DataPath$> | undefined
                this.update_$()
                return
            }
            const refGuid$ = ref$?.ref_guid_$
            if (refGuid$) strictPersistentGuidForType$(mainTable$ as Md_persistent, refGuid$, "Dynamic View changed detail")
            const identity$ = refGuid$ ? dynamicViewDetailIdentity$(refGuid$) : undefined
            const oldPlacement$ = identity$ ? tree$.index$.placement_of_identity_$(identity$) : undefined
            const oldRow$ = identity$ ? tree$.row_for_identity_$(identity$) : undefined
            const wasCurrent$ = !!refGuid$ && (selectNew$ || this.current_row$?.ref$?.ref_guid_$ === refGuid$)
            const oldAncestors$: {identity$: string; scope$: string; anchor$: DynamicViewBranchValue$; position$: number}[] = []
            for (let parent$ = oldRow$?.parentRow; parent$; parent$ = parent$.parentRow) {
                const node$ = tree$.node_for_row_$(parent$.id)
                if (!node$) throw new Error("Dynamic View cached ancestor has no branch node")
                const placement$ = tree$.index$.placement_of_identity_$(node$.identity$)
                if (!placement$) throw new Error("Dynamic View cached ancestor has no branch placement")
                oldAncestors$.push({...placement$, identity$: node$.identity$, anchor$: node$.payload$.key$})
            }
            const oldPath$ = execution$.mode$ === 1
                ? oldAncestors$.map(ancestor$ => ancestor$.anchor$).reverse()
                : oldAncestors$[0]?.anchor$ ?? []
            const request$ = this.request_payload_$
            const response$ = await fetchPost<Record<string, unknown>>("runtime/view", {
                ...request$,
                [q_dynamic_view_api_req.fields_$.branch$.code$]: {"1": execution$.mode$, "2": execution$.levels$,
                    "3": scopes$.get(tree$.root_scope$)!, "4": refGuid$ ?? null,
                    ...(wasCurrent$ || refreshAll$ ? this.branch_expansion_request_$() : {})} satisfies Q_dynamic_view_api_branch_request,
            }, configurationRequestContext$(metadataTypeRoot$(mainTable$).prototype instanceof md_metadata
                ? mainTable$ : this.form$.form_class_$), this.form$.lifetime_signal_$)
            if (!this.acquisition_allowed_$()) return
            if (stale$()) return
            if (response$.ok !== 1) throw operationResponseError$(response$, "View branch focus request failed")
            if (!Array.isArray(response$["1"]) || response$["1"].length ||
                !Array.isArray(response$["2"]) || response$["2"].length || !("5" in response$))
                throw new Error("Invalid Dynamic View branch focus envelope")
            const path$ = decodeDynamicViewBranchFocus$(response$["5"], execution$.mode$,
                execution$.levels$, refGuid$ ?? "",
                ancestorRef$ => strictPersistentGuidForType$(mainTable$ as Md_persistent, ancestorRef$, "Dynamic View focus ancestor"))
            if (wasCurrent$ || refreshAll$) {
                if (response$["7"] !== tree$.index$.initial_tree_view_level$)
                    throw new Error("Tree refresh initial level does not match the request")
                tree$.index$.replace_expansion_$(decodeDynamicViewExpansion$(response$["6"], execution$.mode$,
                    execution$.levels$, key$ => strictPersistentGuidForType$(mainTable$ as Md_persistent, key$, "Tree expansion reference")))
                this.branch_expansion_revision_$ = ++expansionRevision$
            }
            const newPathKey$ = path$ === null ? path$ : execution$.mode$ === 1
                ? (path$ as readonly string[]).slice(0, -1)
                : (path$ as readonly DynamicViewGroupKeyPart$[]).map(part$ =>
                    [part$.field_path$, part$.type_id$, part$.value$])
            const moved$ = JSON.stringify(oldPath$) !== JSON.stringify(newPathKey$)
            const size$ = Math.min(1000, 4 * Math.max(1, this.window_screen_$ ?? 30))
            if (oldPlacement$) {
                await this.request_branch_window_$({kind$: "refresh"}, revision$,
                    {...oldPlacement$, anchor$: refGuid$, size$: !moved$ && !refreshAll$ ? 1 : size$})
                if (stale$()) return
            }
            if (!moved$ && oldPlacement$ && path$ !== null) {
                if (wasCurrent$) {
                    const row$ = tree$.row_for_identity_$(identity$!)
                    const position$ = row$ && tree$.row_index_$(row$.id)
                    if (!row$ || position$ === undefined)
                        throw new Error("Dynamic View changed current row is unavailable")
                    this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
                    this.window_scroll_target_$ = Math.max(0, position$ - Math.floor((this.window_screen_$ ?? 30) / 2))
                }
                if (refreshAll$) await this.refresh_open_branches_$(revision$, refGuid$, oldPlacement$.scope$)
                this.update_$()
                return
            }
            if (moved$) {
                for (const ancestor$ of oldAncestors$) {
                    if (!tree$.row_for_identity_$(ancestor$.identity$)) continue
                    await this.request_branch_window_$({kind$: "refresh"}, revision$,
                        {...ancestor$, size$})
                    if (stale$()) return
                }
            }
            if (path$ === null) {
                if (wasCurrent$) this.current_row$ = undefined
                if (refreshAll$) await this.refresh_open_branches_$(revision$, refGuid$)
                this.update_$()
                return
            }
            let scope$ = tree$.root_scope$
            if (execution$.mode$ === 1) {
                const refs$ = path$ as readonly string[]
                for (const ancestorRef$ of refs$.slice(0, -1)) {
                    const placement$ = tree$.index$.placement_of_identity_$(dynamicViewDetailIdentity$(ancestorRef$))
                    await this.request_branch_window_$({kind$: "refresh"}, revision$,
                        {scope$, anchor$: ancestorRef$, position$: placement$?.position$ ?? 0, size$})
                    if (stale$()) return
                    const ancestorIdentity$ = dynamicViewDetailIdentity$(ancestorRef$)
                    const ancestorRow$ = tree$.row_for_identity_$(ancestorIdentity$)
                    if (!ancestorRow$) throw new Error("Dynamic View focus ancestor is absent from its branch")
                    if (wasCurrent$) tree$.set_expanded_$(ancestorRow$.id, true)
                    scope$ = dynamicViewSourceScopeIdentity$(ancestorRef$)
                    if (!tree$.index$.is_expanded_$(ancestorIdentity$)) return
                }
            } else {
                const groups$ = path$ as readonly DynamicViewGroupKeyPart$[]
                for (let level$ = 1; level$ <= groups$.length; level$++) {
                    const prefix$ = groups$.slice(0, level$)
                    const wire$ = prefix$.map(part$ => [part$.field_path$, part$.type_id$, part$.value$] as const)
                    const groupIdentity$ = dynamicViewGroupScopeIdentity$(prefix$)
                    const placement$ = tree$.index$.placement_of_identity_$(groupIdentity$)
                    await this.request_branch_window_$({kind$: "refresh"}, revision$,
                        {scope$, anchor$: wire$, position$: placement$?.position$ ?? 0, size$})
                    if (stale$()) return
                    const groupRow$ = tree$.row_for_identity_$(groupIdentity$)
                    if (!groupRow$) throw new Error("Dynamic View focus group is absent from its branch")
                    if (wasCurrent$) tree$.set_expanded_$(groupRow$.id, true)
                    scope$ = groupIdentity$
                    if (!tree$.index$.is_expanded_$(groupIdentity$)) return
                }
            }
            const placement$ = tree$.index$.placement_of_identity_$(identity$!)
            await this.request_branch_window_$({kind$: "refresh"}, revision$,
                {scope$, anchor$: refGuid$, position$: placement$?.position$ ?? 0, size$})
            if (stale$()) return
            if (wasCurrent$) {
                const row$ = tree$.row_for_identity_$(identity$!)
                const position$ = row$ && tree$.row_index_$(row$.id)
                if (!row$ || position$ === undefined) throw new Error("Dynamic View changed current row is unavailable")
                this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
                this.window_scroll_target_$ = Math.max(0, position$ - Math.floor((this.window_screen_$ ?? 30) / 2))
            }
            if (refreshAll$) await this.refresh_open_branches_$(revision$, refGuid$)
            this.update_$()
        } finally {
            this.branch_reconciling_$ = false
            if (!this.window_disposed_$) this.window_viewport_$(this.window_view_top_$ ?? 0, this.window_screen_$ ?? 30)
        }
    }

    private async refresh_open_branches_$(revision$: number, currentKey$?: DynamicViewBranchValue$, skipScope$?: string): Promise<void> {
        const tree$ = this.branch_tree_$!
        const scopes$ = this.branch_scopes_$!
        const size$ = Math.min(1000, 4 * Math.max(1, this.window_screen_$ ?? 30))
        const anchors$ = new Map<string, DynamicViewBranchValue$>()
        for (let row$ = currentKey$ == null ? undefined : tree$.row_for_identity_$(dynamicViewDetailIdentity$(currentKey$));
            row$; row$ = row$.parentRow) {
            const node$ = tree$.node_for_row_$(row$.id)!
            const placement$ = tree$.index$.placement_of_identity_$(node$.identity$)!
            anchors$.set(placement$.scope$, node$.payload$.key$)
        }
        for (const [scope$, key$] of [...scopes$]) {
            if (!this.acquisition_allowed_$()) return
            if (this.branch_tree_$ !== tree$ || revision$ !== this.search_load_revision_$) return
            // An unchanged current row has already refreshed this exact sibling scope above.
            if (scope$ === skipScope$) continue
            if (scope$ !== tree$.root_scope$) {
                const identity$ = typeof key$ === "string" ? dynamicViewDetailIdentity$(key$) : scope$
                if (!tree$.row_for_identity_$(identity$) || !tree$.index$.is_expanded_$(identity$)) continue
            }
            await this.request_branch_window_$({kind$: "refresh"}, revision$,
                {scope$, position$: 0, size$, ...(anchors$.has(scope$) ? {anchor$: anchors$.get(scope$)} : {})})
        }
    }

    notify_writing_new_$(ref$: Ref<md_persistent>): void {
        const row$ = this.cached_row_by_guid_$(ref$.ref_guid_$)
        if (row$) this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
        else if (this.update_on_data_change$ !== ui_enum_update_on_data_change.dont_update$) {
            if (this.branch_tree_$) {
                void this.queue_branch_reconciliation_$(() => this.reconcile_branch_change_$(ref$, true))
                    .catch(error$ => console.error("Dynamic View new-row positioning failed", error$))
                return
            }
            this.window_pending_$ = {kind$: "seek", ref$}
            this.cancel_window_timer_$()
            void this.drain_window_$().catch(error$ => console.error("Dynamic View new-row positioning failed", error$))
        }
    }

    private async request_opening_branch_$(key$: FormRowKey$, revision$: number): Promise<void> {
        if (!this.acquisition_allowed_$()) return
        const tree$ = this.branch_tree_$, execution$ = this.branch_execution_$(), main$ = this.data_path$.main_table$
        if (!tree$ || !execution$ || !main$) throw new Error("Opening a tree requires a main table")
        if (typeof key$ === "string") {
            if (!(main$.prototype instanceof md_persistent)) throw new Error("Expected a composite main-table key")
            strictPersistentGuidForType$(main$ as Md_persistent, key$, "Opening tree row")
        } else if (execution$.mode$ !== 2 || main$.prototype instanceof md_persistent || !Array.isArray(key$) ||
            !key$.length || !key$.every(part$ => typeof part$ === "string" || typeof part$ === "boolean" || Number.isFinite(part$))) {
            throw new Error("Invalid grouped main-table key")
        }
        const generation$ = tree$.generation$, navigation$ = this.window_navigation_revision_$
        const expansionRevision$ = this.branch_expansion_revision_$ ?? 0
        const request$ = this.request_payload_$, signature$ = JSON.stringify([request$, execution$])
        const stale$ = () => this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || this.branch_tree_$ !== tree$ || tree$.generation$ !== generation$ ||
            revision$ !== this.search_load_revision_$ || navigation$ !== this.window_navigation_revision_$ ||
            expansionRevision$ !== (this.branch_expansion_revision_$ ?? 0) ||
            signature$ !== JSON.stringify([this.request_payload_$, this.branch_execution_$()])
        const requestedSize$ = Math.min(1000, 4 * Math.max(1, this.window_screen_$ ?? 30))
        const response$ = await fetchPost<Record<string, unknown>>("runtime/view", {
            ...request$,
            [q_dynamic_view_api_req.fields_$.branch$.code$]: {"1": execution$.mode$, "2": execution$.levels$,
                "3": execution$.mode$ === 1 ? null : [], "4": key$, "7": requestedSize$,
                ...this.branch_expansion_request_$()} satisfies Q_dynamic_view_api_branch_request,
        }, configurationRequestContext$(metadataTypeRoot$(main$).prototype instanceof md_metadata ? main$ : this.form$.form_class_$), this.form$.lifetime_signal_$)
        if (stale$()) return
        if (response$.ok !== 1) throw operationResponseError$(response$, "Opening tree request failed")
        if (!Array.isArray(response$["1"]) || response$["1"].length ||
            !Array.isArray(response$["2"]) || response$["2"].length || !("5" in response$) ||
            response$["7"] !== tree$.index$.initial_tree_view_level$)
            throw new Error("Invalid opening tree envelope")
        const validateRef$ = (ref$: string) => strictPersistentGuidForType$(main$ as Md_persistent, ref$, "Opening tree ancestor")
        const path$ = decodeDynamicViewBranchFocus$(response$["5"], execution$.mode$, execution$.levels$, key$, validateRef$)
        const expansion$ = decodeDynamicViewExpansion$(response$["6"], execution$.mode$, execution$.levels$, validateRef$)
        const targets$: {scope$: string; wire$: Q_dynamic_view_api_branch_request["3"]; anchor$?: DynamicViewBranchValue$}[] = []
        if (path$ === null) targets$.push({scope$: tree$.root_scope$, wire$: execution$.mode$ === 1 ? null : []})
        else if (execution$.mode$ === 1) {
            const refs$ = path$ as readonly string[]
            refs$.forEach((ref$, index$) => targets$.push({scope$: dynamicViewSourceScopeIdentity$(index$ ? refs$[index$ - 1] : null),
                wire$: index$ ? refs$[index$ - 1] : null, anchor$: ref$}))
        } else {
            const groups$ = path$ as readonly DynamicViewGroupKeyPart$[]
            for (let index$ = 0; index$ <= groups$.length; index$++) {
                const prefix$ = groups$.slice(0, index$)
                targets$.push({scope$: dynamicViewGroupScopeIdentity$(prefix$),
                    wire$: prefix$.map(part$ => [part$.field_path$, part$.type_id$, part$.value$] as const),
                    anchor$: index$ === groups$.length ? key$ : groups$.slice(0, index$ + 1)
                        .map(part$ => [part$.field_path$, part$.type_id$, part$.value$] as const)})
            }
        }
        const windows$ = response$["8"]
        if (!targets$.length || !Array.isArray(windows$) || windows$.length !== targets$.length ||
            windows$.some(value$ => !value$ || typeof value$ !== "object" || Array.isArray(value$)))
            throw new Error("Invalid opening tree windows")
        const size$ = Math.min(requestedSize$, Math.floor(1000 / targets$.length))
        // Validate every window and its projected values before publishing any rows.
        for (let index$ = 0; index$ < targets$.length; index$++) {
            await this.request_branch_window_$({kind$: "refresh"}, revision$, {...targets$[index$], position$: 0, size$},
                {body$: windows$[index$], scope$: targets$[index$].wire$, validate_only$: true})
            if (stale$()) return
        }
        tree$.index$.replace_expansion_$(expansion$)
        for (let index$ = 0; index$ < targets$.length; index$++) {
            // Do not render a partly installed ancestor chain at the previous
            // scroll position: it can queue an unnecessary first-branch read.
            await this.request_branch_window_$({kind$: "refresh"}, revision$, {...targets$[index$], position$: 0, size$},
                {body$: windows$[index$], scope$: targets$[index$].wire$, validate_only$: false}, false)
            if (stale$()) return
        }
        if (path$ !== null) {
            const row$ = tree$.row_for_identity_$(dynamicViewDetailIdentity$(key$))
            const position$ = row$ && tree$.row_index_$(row$.id)
            if (!row$ || position$ === undefined) throw new Error("Opening tree row is absent from its windows")
            this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
            this.window_scroll_target_$ = Math.max(0, position$ - Math.floor((this.window_screen_$ ?? 30) / 2))
        }
        this.update_$()
    }

    private async request_branch_window_$(intent$: NonNullable<typeof this.window_pending_$>, revision$: number,
        placement$?: {scope$: string; anchor$?: DynamicViewBranchValue$; position$: number; size$: number},
        supplied$?: {body$: Record<string, unknown>; scope$: Q_dynamic_view_api_branch_request["3"]; validate_only$: boolean},
        publish$ = true): Promise<void> {
        if (!supplied$ && !this.acquisition_allowed_$()) return
        const tree$ = this.branch_tree_$
        const scopes$ = this.branch_scopes_$
        const execution$ = this.branch_execution_$()
        if (!tree$ || !scopes$ || !execution$) throw new Error("Dynamic View branch state is unavailable")
        const dynamicView$ = this.data_path$
        const mainTable$ = dynamicView$.main_table$
        const fields$ = this.effective_fields_for_request_$()
        const request$ = this.request_payload_$
        const signature$ = JSON.stringify([request$, execution$])
        const generation$ = tree$.generation$
        const expansionRevision$ = this.branch_expansion_revision_$ ?? 0
        const screen$ = Math.max(1, this.window_screen_$ ?? 30)
        const size$ = Math.min(1000, 4 * screen$)
        const top$ = intent$.kind$ === "seek" && intent$.index$ !== undefined
            ? Math.max(0, Math.min(intent$.index$ - Math.floor(screen$ / 2),
                Math.max(0, (tree$.visible_total_$ ?? 0) - screen$)))
            : this.window_scroll_$ ?? this.window_view_top_$ ?? 0
        const target$ = placement$ ?? (intent$.kind$ === "refresh" || tree$.visible_total_$ === undefined
            ? {scope$: tree$.root_scope$, position$: 0, size$}
            : intent$.kind$ === "expand" && intent$.scope$
                ? {scope$: intent$.scope$, position$: 0, size$}
                : tree$.missing_window_$(top$, screen$, size$,
                    intent$.kind$ === "seek" ? intent$.index$ : undefined))
        if (!target$) return
        if (!supplied$ && !scopes$.has(target$.scope$)) throw new Error("Dynamic View branch scope has no validated wire key")
        const scopeValue$ = supplied$ ? supplied$.scope$ : scopes$.get(target$.scope$)!
        const capacity$ = supplied$ ? target$.size$ : tree$.index$.window_capacity_$(target$.scope$, target$.size$)
        const window$ = placement$?.anchor$ == null
            ? q_window_request.adjust_value$({mode$: q_window_mode.position$,
                position$: target$.position$, size$: capacity$})
            : q_window_request.adjust_value$({mode$: q_window_mode.around$.ref$,
                anchor$: placement$.anchor$, before$: Math.floor((capacity$ - 1) / 2), size$: capacity$})
        const stale$ = () => this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || this.branch_tree_$ !== tree$ ||
            expansionRevision$ !== (this.branch_expansion_revision_$ ?? 0) ||
            generation$ !== tree$.generation$ || revision$ !== (this.search_load_revision_$ ?? 0) ||
            signature$ !== JSON.stringify([this.request_payload_$, this.branch_execution_$()])
        const response$: Record<string, unknown> = supplied$ ? {ok: 1, ...supplied$.body$} : await fetchPost<Record<string, unknown>>("runtime/view", {
            ...request$,
            [q_dynamic_view_api_req.fields_$.window$.code$]: window$.toJSON("0"),
            [q_dynamic_view_api_req.fields_$.branch$.code$]: {"1": execution$.mode$, "2": execution$.levels$,
                "3": scopeValue$, ...this.branch_expansion_request_$(),
                "8": tree$.index$.retained_identities_$(target$.scope$).map(identity$ => JSON.parse(identity$.slice(2)))} satisfies Q_dynamic_view_api_branch_request,
        }, configurationRequestContext$(mainTable$ && metadataTypeRoot$(mainTable$).prototype instanceof md_metadata
            ? mainTable$ : this.form$.form_class_$), this.form$.lifetime_signal_$)
        if (stale$()) return
        if (response$.ok !== 1) throw operationResponseError$(response$, "View branch request failed")
        const messages$ = decodeOperationMessages$(response$)
            .filter(message$ => message$.level$ === "error" || message$.level$ === "warning")
        const {ok: _ok$, msg: _msg$, configuration_version: _version$, ...body$} = response$
        if (placement$?.anchor$ != null &&
            (body$["3"] as Record<string, unknown> | undefined)?.["3"] === false) {
            if (supplied$) throw new Error("Opening branch anchor is absent from its window")
            return this.request_branch_window_$(intent$, revision$,
                {scope$: placement$.scope$, position$: placement$.position$, size$: placement$.size$}, undefined, publish$)
        }
        const report$ = this.report_binding_$ && this.take_report_$(body$, fields$)
        const decoded$ = decodeDynamicViewBranchWindow$(body$, {mode$: execution$.mode$, scope$: scopeValue$,
            levels$: execution$.levels$, projection_count$: fields$.length, max_rows$: window$.size$,
            snapshot$: `branch-response-${++this.branch_response_sequence_$!}`,
            validate_detail_key_$: key$ => {
                if (mainTable$?.prototype instanceof md_persistent) {
                    if (typeof key$ !== "string") throw new Error("Persistent Dynamic View branch key must be a reference")
                    strictPersistentGuidForType$(mainTable$ as Md_persistent, key$, "Dynamic View branch detail")
                } else if (key$ === null) throw new Error("Dynamic View branch detail key is empty")
            }})
        const parentIdentity$ = execution$.mode$ === 1 && typeof scopeValue$ === "string"
            ? dynamicViewDetailIdentity$(scopeValue$) : target$.scope$
        if (!supplied$?.validate_only$ && target$.scope$ !== tree$.root_scope$ && !tree$.row_for_identity_$(parentIdentity$)) return
        const refsJson$ = body$[q_dynamic_view_api_res.fields_$.refs$.code$]
        if (!Array.isArray(refsJson$) || refsJson$.some(ref$ => !ref$ || typeof ref$ !== "object" || Array.isArray(ref$)))
            throw new Error("Invalid Dynamic View branch reference array")
        const mainRoot$ = mainTable$ ? metadataTypeRoot$(mainTable$) : metadataTypeRoot$(this.form$.form_class_$)
        const resolutionRoot$ = mainRoot$.prototype instanceof md_metadata
            ? mainRoot$ : metadataTypeRoot$(this.form$.form_class_$)
        const presentations$ = prepareReferencePresentations$(refsJson$ as Q_dynamic_view_api_ref[],
            resolutionRoot$, "Dynamic View branch")
        const decodedNodes$ = [...decoded$.rows$, ...(decoded$.retained$ ?? []).map(entry$ => entry$.node$)]
        const realRows$: Q_dynamic_view_api_data_row[] = decodedNodes$.flatMap(node$ => {
            if (node$.payload$.kind$ !== 1) return []
            const key$ = node$.payload$.key$
            if (key$ === null) throw new Error("Dynamic View branch detail key is empty")
            return [[0, key$, ...node$.payload$.values$]]
        })
        const preparedDetails$ = prepareDynamicViewRows$(realRows$, fields$, presentations$.refs_by_guid$,
            "Dynamic View branch", resolutionRoot$, !!mainTable$ && mainTable$.prototype instanceof md_persistent)
        let detailIndex$ = 0
        const preparedNodes$ = decodedNodes$.map(node$ => {
            const rowData$: dynamic_view_stub_row = {group_caption$: node$.payload$.kind$ === 2
                ? node$.payload$.caption$?.trim() ? node$.payload$.caption$ : "(Empty)" : undefined}
            if (node$.payload$.kind$ === 1) {
                const prepared$ = preparedDetails$[detailIndex$++]
                fields$.forEach((field$, index$) => { rowData$[field$.name$ as DollarKey] = prepared$.values$[index$] })
                if (prepared$.ref$) rowData$.ref$ = prepared$.ref$
                rowData$.default_picture_$ = standardRowPictureIndex$(rowData$, prepared$.ref$?.metadata_$)
            }
            return {...node$, payload$: {kind$: node$.payload$.kind$, key$: node$.payload$.key$,
                row_data$: rowData$} satisfies PreparedDynamicViewBranchPayload$}
        })
        const preparedWindow$ = {...decoded$, rows$: preparedNodes$.slice(0, decoded$.rows$.length),
            retained$: decoded$.retained$?.map((entry$, index$) => ({position$: entry$.position$,
                node$: preparedNodes$[decoded$.rows$.length + index$]}))}
        if (stale$()) return
        if (supplied$?.validate_only$) return
        applyPreparedReferencePresentations$(presentations$)
        if (!tree$.replace_window_$(preparedWindow$, generation$)) return
        if (report$) this.report_binding_$!.update$({...report$, selection$: this.report_caption_$()})
        for (const node$ of preparedNodes$) {
            if (!node$.children_scope$) continue
            const key$ = node$.payload$.key$
            if (execution$.mode$ === 1) {
                if (typeof key$ !== "string") throw new Error("Source-tree child scope key is invalid")
                scopes$.set(node$.children_scope$, key$)
            } else {
                if (!Array.isArray(key$)) throw new Error("Grouped child scope key is invalid")
                scopes$.set(node$.children_scope$, key$ as Q_dynamic_view_api_branch_request["3"])
            }
        }
        this.load_messages_$ = messages$
        this.window_dirty_$ = false
        delete this.window_failed_top_$
        if (intent$.kind$ === "seek" && intent$.index$ !== undefined) {
            const rowId$ = tree$.row_id_at_$(intent$.index$)
            const row$ = rowId$ === undefined ? undefined : this.source_$?.getById(rowId$)
            if (row$) this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
            delete this.window_navigation_index_$
        }
        if (publish$) this.update_$()
    }

    private async request_window_$(intent$: NonNullable<typeof this.window_pending_$>, revision$: number) {
        if (!this.acquisition_allowed_$()) return
        if (this.branch_tree_$ && intent$.key$ !== undefined) return this.request_opening_branch_$(intent$.key$, revision$)
        const branchTree$ = this.branch_tree_$
        if (branchTree$) {
            if (intent$.kind$ !== "refresh" || !this.initial_tree_view_level$ || branchTree$.visible_total_$ !== undefined)
                return this.request_branch_window_$(intent$, revision$)
            // Expose the first viewport once its initially expanded folders have their rows.
            // Branches below that viewport stay lazy, including when every level is expanded.
            this.branch_initial_revision_$ = revision$
            try {
                await this.request_branch_window_$(intent$, revision$, undefined, undefined, false)
                const screen$ = Math.max(1, this.window_screen_$ ?? 30)
                let previous$: string | undefined
                while (this.branch_tree_$ === branchTree$ && revision$ === this.search_load_revision_$ && this.acquisition_allowed_$()) {
                    const target$ = branchTree$.missing_window_$(0, screen$, Math.min(1000, 4 * screen$))
                    if (!target$) break
                    const key$ = JSON.stringify(target$)
                    if (key$ === previous$) break
                    previous$ = key$
                    await this.request_branch_window_$({kind$: "viewport"}, revision$, target$, undefined, false)
                }
            } finally {
                if (this.branch_initial_revision_$ === revision$) delete this.branch_initial_revision_$
            }
            return
        }
        const dynamicView$ = this.data_path$
        const mainTable$ = dynamicView$.main_table$
        const mainRoot$ = mainTable$ ? metadataTypeRoot$(mainTable$) : metadataTypeRoot$(this.form$.form_class_$)
        const resolutionRoot$ = mainRoot$.prototype instanceof md_metadata
            ? mainRoot$ : metadataTypeRoot$(this.form$.form_class_$)
        const source$ = this.source_$
        if (!source$) throw new Error("Dynamic View source is unavailable")
        const fields$ = this.effective_fields_for_request_$()
        const request$ = this.request_payload_$
        const settings$ = JSON.stringify(request$)
        const scrollRevision$ = this.window_scroll_revision_$ ?? 0
        const navigationRevision$ = this.window_navigation_revision_$ ?? 0
        const screen$ = this.window_screen_$ ?? 30
        const top$ = intent$.index$ ?? this.window_view_top_$ ?? 0
        const first$ = Math.floor(top$)
        let start$ = Math.max(0, first$ - 3 * screen$)
        let end$ = Math.ceil(top$) + 4 * screen$
        const oldEnd$ = this.window_start_$ + this.window_length_$
        if (intent$.kind$ === "viewport" && !this.window_dirty_$ && start$ <= oldEnd$ && end$ >= this.window_start_$) {
            start$ = Math.min(start$, this.window_start_$ - (first$ - this.window_start_$ <= 2 * screen$ ? 3 * screen$ : 0))
            end$ = Math.max(end$, oldEnd$ + (oldEnd$ - Math.ceil(top$) - screen$ <= 2 * screen$ ? 3 * screen$ : 0))
            start$ = Math.max(0, first$ - 5 * screen$, start$)
            end$ = Math.min(Math.ceil(top$) + 6 * screen$, end$)
        }
        const oldId$ = this.window_rows_$?.[first$ - this.window_start_$]
        const oldRow$ = oldId$ === undefined ? undefined : source$.getById(oldId$) as Row<dynamic_view_stub_row> | undefined
        const anchor$ = intent$.key$ ?? intent$.ref$ ?? (oldRow$ ? this.row_keys_map_$.get(oldRow$) : undefined)
        // A refreshed/opening anchor has no position in the new result yet. Budget
        // both sides together instead of borrowing the old (possibly two-row) range.
        const rebasedAnchor$ = anchor$ !== undefined && (intent$.kind$ === "refresh" || intent$.key$ !== undefined || intent$.ref$ !== undefined)
        const size$ = Math.max(1, Math.min(1000, Math.max(end$ - start$, rebasedAnchor$ ? 7 * screen$ : 0)))
        const before$ = Math.min(size$ - 1, rebasedAnchor$ ? 3 * screen$ : first$ - start$)
        const window$ = anchor$ !== undefined ? q_window_request.adjust_value$({mode$: q_window_mode.around$, anchor$, before$, size$, position$: start$})
            : q_window_request.adjust_value$({mode$: q_window_mode.position$, position$: start$, size$})
        const stale$ = () => this.window_disposed_$ || this.form$.lifetime_signal_$.aborted || revision$ !== (this.search_load_revision_$ ?? 0) ||
            settings$ !== JSON.stringify(this.request_payload_$)
        const read$ = async (window$: q_window_request, fallbackPosition$?: number) => {
            if (!this.acquisition_allowed_$()) return
            const response$ = await fetchPost<Record<string, unknown>>("runtime/view", {
                ...request$, [q_dynamic_view_api_req.fields_$.window$.code$]: {
                    ...window$.toJSON("0") as Record<string, unknown>,
                    // Zero must stay explicit: omission retains the legacy
                    // unavailable-anchor response for callers without fallback.
                    ...(fallbackPosition$ !== undefined ? {[q_window_request.fields_$.position$.code$]: fallbackPosition$} : {}),
                },
            }, configurationRequestContext$(mainTable$ && metadataTypeRoot$(mainTable$).prototype instanceof md_metadata
                ? mainTable$ : this.form$.form_class_$), this.form$.lifetime_signal_$)
            if (stale$()) {
                // A settings change may invalidate the response without scheduling another window.
                if (!this.window_disposed_$ && this.window_dirty_$) this.window_pending_$ ??= {kind$: "refresh"}
                return
            }
            if (response$.ok !== 1) {
                throw operationResponseError$(response$, "View window request failed")
            }
            const messages$ = decodeOperationMessages$(response$)
                .filter(message$ => message$.level$ === "error" || message$.level$ === "warning")
            const {ok: _ok$, msg: _msg$, configuration_version: _version$, ...body$} = response$
            const report$ = this.report_binding_$ && this.take_report_$(body$, fields$)
            const info$ = body$[q_dynamic_view_api_res.fields_$.window$.code$]
            delete body$[q_dynamic_view_api_res.fields_$.window$.code$]
            if (!info$ || typeof info$ !== "object" || Array.isArray(info$)) throw new Error("View window boundaries are missing")
            const raw$ = info$ as Record<string, unknown>
            if (Object.keys(raw$).length !== 4 || !["1", "2", "3", "4"].every(key$ => key$ in raw$) ||
                !Number.isSafeInteger(raw$["1"]) || Number(raw$["1"]) < 0 ||
                !Number.isSafeInteger(raw$["2"]) || Number(raw$["2"]) < 0 || typeof raw$["3"] !== "boolean" ||
                !Number.isSafeInteger(raw$["4"]) || Number(raw$["4"]) < -1 || raw$["3"] !== (Number(raw$["4"]) >= 0))
                throw new Error("Invalid View window boundaries")
            const rowKey$ = mainTable$ ? !(mainTable$.prototype instanceof md_persistent)
                : dynamicView$.key_type$?.ref_guid_$ === q_dynamic_list_key_type.row_key$.ref$.ref_guid_$
            const decoded$ = decodeDynamicViewResponse$(body$, mainTable$, fields$, rowKey$)
            const infoValue$ = q_window_result.adjust_value$({before$: Number(raw$["1"]), after$: Number(raw$["2"]),
                anchor_found$: raw$["3"], anchor_position$: Number(raw$["4"])})
            const total$ = infoValue$.before$ + decoded$.data$.length + infoValue$.after$
            if (!Number.isSafeInteger(total$) || total$ > 2147483647 || decoded$.data$.length > window$.size$ ||
                infoValue$.anchor_position$ >= total$ || decoded$.data$.some(row$ => row$[0] !== 0))
                throw new Error("Invalid flat View window range")
            if (report$ && report$.count$ !== total$) throw new Error("View window and report counts disagree")
            return {...decoded$, info$: infoValue$, total$, messages$, report$}
        }
        const response$ = await read$(window$, anchor$ !== undefined ? start$ : undefined)
        if (!response$) return
        const anchorFound$ = response$.info$.anchor_found$
        // Around includes a positional fallback in this response. Deleted,
        // filtered and RLS-hidden anchors remain deliberately indistinguishable.
        const {data$, refs$, info$, total$, messages$} = response$
        this.load_messages_$ = messages$
        const presentations$ = prepareReferencePresentations$(refs$, resolutionRoot$, "Dynamic View")
        const preparedRows$ = prepareDynamicViewRows$(
            data$,
            fields$,
            presentations$.refs_by_guid$,
            "Dynamic View",
            resolutionRoot$,
            !!mainTable$ && mainTable$.prototype instanceof md_persistent,
        )
        const oldRows$ = dynamicViewSourceRows$(source$, this.row_keys_map_$)
        const current$ = this.current_row$ as unknown as Row<dynamic_view_stub_row> | undefined
        let pin$ = current$ && source$.getById(current$)
        let pinResponse$: Awaited<ReturnType<typeof read$>>
        const pinKey$ = pin$ ? this.row_keys_map_$.get(pin$) : undefined
        // A refresh seeks its current key. The first response authoritatively
        // excludes a missing anchor even when the fallback window has other rows.
        if (pin$ && pinKey$ !== undefined && anchor$ !== undefined && !anchorFound$ &&
            JSON.stringify(pinKey$) === JSON.stringify(anchor$)) pin$ = undefined
        // Never merge a separately re-read row into a report snapshot.
        if (this.report_binding_$ && intent$.kind$ === "refresh" && !data$.some(row$ => JSON.stringify(row$[1]) === JSON.stringify(pinKey$)))
            pin$ = undefined
        if (pin$ && pinKey$ !== undefined && intent$.kind$ === "refresh" &&
            !data$.some(row$ => JSON.stringify(row$[1]) === JSON.stringify(pinKey$))) {
            pinResponse$ = await read$(q_window_request.adjust_value$({mode$: q_window_mode.around$, anchor$: pinKey$, size$: 1}))
            // A hidden/deferred read is not an empty authority result for the pinned row.
            if (!pinResponse$ || stale$()) return
            if (!pinResponse$?.data$.length) pin$ = undefined
        }
        if (!total$) pin$ = undefined
        applyPreparedReferencePresentations$(presentations$)
        reconcileDynamicViewRows$(source$, preparedRows$, fields$, oldRows$, this.row_keys_map_$, pin$)
        if (pin$ && pinResponse$?.data$.length) {
            const pinPresentations$ = prepareReferencePresentations$(pinResponse$.refs$, resolutionRoot$, "Dynamic View current row")
            const [preparedPin$] = prepareDynamicViewRows$(pinResponse$.data$, fields$, pinPresentations$.refs_by_guid$, "Dynamic View current row", resolutionRoot$,
                !!mainTable$ && mainTable$.prototype instanceof md_persistent)
            applyPreparedReferencePresentations$(pinPresentations$)
            fields$.forEach((field$, index$) => pin$!.set(field$.name$ as DollarKey, preparedPin$.values$[index$]))
        }
        this.window_rows_by_guid_$ = dynamicViewSourceRows$(source$, this.row_keys_map_$)
        this.window_rows_$ = preparedRows$.map(row$ => this.window_rows_by_guid_$!.get(row$.identity$)!.id)
        this.window_start_value_$ = info$.before$
        this.window_total_value_$ = total$
        if (response$.report$) this.report_binding_$!.update$({...response$.report$, selection$: this.report_caption_$()})
        this.window_dirty_$ = false
        delete this.window_failed_top_$
        if (this.current_row$ && ![...source$.iterate(true)].includes(this.current_row$ as unknown as Row<dynamic_view_stub_row>)) this.current_row$ = undefined
        // Later keys supersede the selection goal, not valid rows from the same query.
        if (intent$.kind$ === "seek" && navigationRevision$ === (this.window_navigation_revision_$ ?? 0) &&
            this.window_pending_$?.kind$ !== "seek") {
            const position$ = info$.anchor_found$ ? info$.anchor_position$ : Math.min(first$, Math.max(0, total$ - 1))
            const rowId$ = this.window_row_id_$(position$)
            const row$ = rowId$ === undefined ? undefined : source$.getById(rowId$)
            if (row$) this.current_row$ = row$ as unknown as TreeDataPathRuntimeRow<DataPath$>
            delete this.window_navigation_index_$
            const visibleSize$ = this.window_view_size_$ ?? screen$
            const visibleTop$ = this.window_view_top_$ ?? 0
            this.window_scroll_target_$ = intent$.ref$ || intent$.key$ !== undefined ? Math.max(0, position$ - Math.floor(screen$ / 2))
                : position$ < visibleTop$ ? position$ : Math.max(visibleTop$, position$ + 1 - visibleSize$)
        } else if (intent$.kind$ !== "seek" && scrollRevision$ === (this.window_scroll_revision_$ ?? 0)) {
            this.window_scroll_target_$ = Math.max(0, Math.min(
                info$.anchor_found$ ? info$.anchor_position$ + top$ - first$ : top$, Math.max(0, total$ - (this.window_view_size_$ ?? screen$))))
        }
        if (!this.window_needs_load_$()) this.cancel_window_timer_$()
        // Publish each accepted portion even when the keyboard has queued a farther target.
        this.update_$()
    }

    get reference_choice_$() {
        const parameters$ = this.form$.parameters$ as Sys_ui_default_list_parameters
        if ((parameters$.choice_mode$ || this.choice_mode$) && this.form$.main_field_$ === this && parameters$.list_class$ === this.data_path$?.main_table$)
            return parameters$
    }

    reference_row_selectable_$() {
        const row$ = this.current_data$ as dynamic_view_stub_row | undefined
        const mode$ = this.reference_choice_$?.choice_folders_and_items$
        return isRef$(row$?.ref$) && (objectIsFolder$(row$)
            ? mode$ !== ui_enum_folders_and_items.items$ : mode$ !== ui_enum_folders_and_items.folders$)
    }

    select_reference_$(activate$ = false) {
        const choice$ = this.reference_choice_$
        const ref$ = (this.current_data$ as dynamic_view_stub_row | undefined)?.ref$
        if (activate$ && objectIsFolder$(this.current_data$) && choice$?.choice_folders_and_items$ !== ui_enum_folders_and_items.folders$ && this.current_row$) {
            const rowId$ = this.current_row$.id
            if (this.window_has_children_$(rowId$)) this.window_toggle_expansion_$(rowId$, !this.window_is_expanded_$(rowId$))
            return true
        }
        return !!choice$ && this.reference_row_selectable_$() && isRef$(ref$) && ref$.metadata_$ === choice$.list_class$ &&
            typeAllows$(this.form$, {type$: ref$.metadata_$.code$}) && this.form$.close$(ref$, {skip_before_close$: true})
    }

    private async open_list_options_$() {
        const view$ = this.data_path$
        if (!(view$ instanceof md_dynamic_view)) return
        if (this.form$.lifetime_signal_$.aborted) return
        const titles$ = new Map(this.automatic_group_columns_$().map(f$ => [qFieldKey$(f$.available_field$.field$), f$.title$]))
        await openListOptions$(this.form$, view$, titles$, changes$ => this.apply_list_options_$(changes$),
            dynamicViewSourceParent$(view$) ? effectiveDynamicViewMode$(view$, this.representation$) === q_dynamic_view_effective_mode.source_tree$ : undefined)
    }

    private async apply_list_options_$(changes$: OptionsChanges$) {
        const settings$ = this.data_path$.settings$.firstRow ?? this.data_path$.settings$.addLast({})
        const previous$ = {filter$: settings$.filter$, order$: settings$.order$, structure$: settings$.structure$, conditional_appearance$: settings$.conditional_appearance$}
        const previousRepresentation$ = this.representation$
        this.capture_browser_defaults_$()
        this.applying_list_options_$ = true
        try {
            if (changes$.filter$) {
                restoreProtectedListFilters$(changes$.filter$, previous$.filter$)
                settings$.filter$ = changes$.filter$
            }
            if (changes$.conditional_appearance$) settings$.conditional_appearance$ = changes$.conditional_appearance$
            if (changes$.order$) settings$.order$ = changes$.order$
            if (changes$.structure$) settings$.structure$ = changes$.structure$
            if (changes$.sourceHierarchy$ !== undefined) this.representation$ = changes$.sourceHierarchy$ ? ui_enum_table_representation.tree$ : ui_enum_table_representation.list$
            assertDynamicViewSettings$(this.data_path$, this.name$)
            await this.refresh_$()
            if (this.load_state_$ === "error") throw this.load_error_$
        } catch (error$) {
            Object.assign(settings$, previous$)
            this.representation$ = previousRepresentation$
            await this.refresh_$()
            throw error$
        } finally {
            delete this.applying_list_options_$
            this.update_$()
            invalidateUI()
        }
        this.save_browser_settings_$?.()
    }

    get_auto_commands_$(): Record<string, sys_ui_form_command> {
        const configure_list$ = standardObjectCommand$("Configure list…", () =>
            withObjectCommandErrors$(this.form$, () => this.open_list_options_$()), undefined, true)
        const choice$ = this.reference_choice_$
        if (choice$) {
            const select$ = standardObjectCommand$("Select", () => this.select_reference_$())
            select$.current_row_use$ = ui_enum_current_row_use.use$
            const commands$: Record<string, sys_ui_form_command> = {select_choice$: select$, refresh$: standardObjectCommand$("Refresh", () => this.refresh_$(), "F5")}
            const creation$ = choice$.field_creation_$
            if (this.change_row_set$ !== false && !this.object_forms_read_only_$ && creation$?.allowed_$()) {
                const create$ = standardObjectCommand$("+ Create", () => withObjectCommandErrors$(this.form$, async () => {
                    if (this.object_forms_read_only_$ || !creation$.allowed_$()) return
                    const ref$ = await creation$.open_$(this.form$)
                    if (ref$ && !this.form$.lifetime_signal_$.aborted && !this.object_forms_read_only_$ && creation$.allowed_$())
                        this.form$.close$(ref$, {skip_before_close$: true})
                }), "Insert")
                create$.required_capability$ = {type$: choice$.list_class$.code$, mask$: TypeCapability.create}
                commands$.create_choice$ = create$
            }
            return commands$
        }
        return {
            ...dynamicViewAutomaticCommands$(this),
            ...(this.choice_mode$ || this.form$.parameters$.choice_mode$ ? {} : {...this.get_list_settings_auto_commands_$?.(), configure_list$}),
        }
    }

    open_current_row_$(current$?: () => boolean) {
        return withObjectCommandErrors$(this.form$, () => openCurrentDynamicViewRow$(this, current$))
    }

    get_auto_command_groups_$() {
        if (this.choice_mode$ || this.form$.parameters$.choice_mode$) return []
        return [
            ...dynamicViewAutomaticCommandGroups$(this),
            ...(this.automatic_object_commands$ !== false && this.data_path$?.main_table$ ? configurationCommandGroups$(this.form$, this.data_path$.main_table$,
                () => this.selected_rows$?.length ? this.selected_command_refs_$() : this.current_command_refs_$(),
                {current$: () => this.current_command_refs_$(), readOnly$: this.object_forms_read_only_$}) : []),
            ...this.get_list_settings_auto_command_groups_$?.() ?? [],
        ]
    }

    get current_data$(): TreeDataPathRuntimeRow<DataPath$> | undefined {
        return this.current_row$ && this.source_$?.resolve_current_data$(
            this.current_row$ as unknown as Row<dynamic_view_stub_row>,
        ) as unknown as TreeDataPathRuntimeRow<DataPath$> | undefined
    }

    private initialize_row_controller_$() {
        if (!this.row_subscription_$ && this.form$.main_field_$ === this) {
            this.row_subscription_$ = this.form$.use$(this.path$.current_row$)(() => {
                this.current_key_$()
                this.form$.publish_row_url_$()
            })
            this.form$.register_row_controller_$({item$: this, read$: () => this.current_key_$(),
                resume$: () => {
                    const row$ = this.current_row$ as unknown as Row<dynamic_view_stub_row> | undefined
                    return row$ && this.branch_tree_$?.node_for_row_$(row$.id)?.payload$.kind$ === 2
                        ? this.last_detail_key_$ : undefined
                },
                apply$: (value$, url$, current$) => this.apply_opening_row_$(value$, url$, current$),
                new$: () => {
                    const main$ = this.data_path$.main_table$
                    if (!main$ || !(main$.prototype instanceof md_persistent)) throw new Error("This list does not support creating objects.")
                    if (this.automatic_object_commands$ !== false && this.change_row_set$ !== false && standardObjectType$(main$) && !this.choice_mode$ && !this.form$.parameters$.choice_mode$ && !this.object_forms_read_only_$ && typeAllows$(this.form$, {type$: main$.code$, mask$: TypeCapability.create}))
                        void openPersistentObjectForm$(this, main$ as Md_persistent)
                },
                open$: async current$ => {
                    const main$ = this.data_path$.main_table$
                    if (!main$ || this.form$.owner_form_$ !== this.form$.layout_states_$.manager$ ||
                        !this.form$.layout_states_$.workspace_active$ || this.form$.row_state_$.object_form$) return
                    await this.open_current_row_$(() => current$() && this.form$.layout_states_$.workspace_active$)
                }})
        }
    }

    browser_settings_ready_$() {
        if (this.form$.main_field_$ === this) {
            const parameters$ = this.form$.parameters$ as Sys_ui_default_list_parameters
            const fieldParameters$ = this.reference_choice_$?.field_choice_parameters_$
            if (parameters$.reference_filter_$ || fieldParameters$)
                this.set_reference_filter_$(parameters$.reference_filter_$, fieldParameters$, this.data_path$.main_table$ ?? undefined)
        }
        this.before_initial_load$?.(this.data_path$)
        this.initialize_row_controller_$()
        if (this.reference_choice_$) this.form$.init_focus_$(this)
    }

    async refresh_characteristic_list_$() {
        if (this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return
        if (!this.acquisition_visible_$()) {
            if (this.has_characteristic_columns_$()) {
                this.deferred_capabilities_$ = true
                delete this.characteristic_capabilities_request_$
                delete this.capabilities_continuation_$
            }
            this.defer_acquisition_$(true)
            return
        }
        const capabilities$ = this.load_characteristic_capabilities_$()
        if (capabilities$) {
            if (this.capabilities_continuation_$?.capabilities$ === capabilities$) {
                this.deferred_refresh_$ = true
                return this.capabilities_continuation_$.promise$
            }
            const continuation$ = (async () => {
                try {
                    const loaded$ = await capabilities$
                    if (loaded$ === false || this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return
                    if (!this.acquisition_visible_$()) {
                        this.defer_acquisition_$(true)
                        return
                    }
                    this.initialize_characteristic_kind_control_$()
                    this.update_$()
                    if (this.deferred_load_$) {
                        this.deferred_refresh_$ = true
                        await this.run_deferred_data_$()
                        return
                    }
                    await this.refresh_$()
                } finally {
                    if (this.capabilities_continuation_$?.capabilities$ === capabilities$) delete this.capabilities_continuation_$
                }
            })()
            this.capabilities_continuation_$ = {capabilities$, promise$: continuation$}
            return continuation$
        }
        await this.refresh_$()
    }

    private selected_characteristic_kind_$() {
        const value$: unknown = this.characteristic_kind_$
        if (value$ == null) return undefined
        const type$ = this.characteristic_kind_scope_$?.type$
        if (!type$ || !isRef$(value$) || value$.metadata_$ !== type$) throw new Error("Invalid characteristic kind")
        return Object.is(value$, type$.empty_value_$) ? undefined
            : strictPersistentGuidForType$(type$, value$.ref_guid_$, "Characteristic kind")
    }

    private selected_characteristic_filters_$() {
        const values$: Record<string, string> = {}
        for (const field$ of this.characteristic_kind_scope_$?.matches$ ?? []) {
            const id$ = String(metadataFieldId$(field$))
            const value$: unknown = this.characteristic_match_values_$?.[id$]?.value$
            const type$ = field$.value_type$ as Md_persistent
            if (value$ == null || Object.is(value$, type$.empty_value_$)) continue
            if (!isRef$(value$) || value$.metadata_$ !== type$) throw new Error("Invalid characteristic selector value")
            values$[id$] = strictPersistentGuidForType$(type$, value$.ref_guid_$, "Characteristic selector")
        }
        return Object.keys(values$).length ? values$ : undefined
    }

    private initialize_characteristic_kind_control_$() {
        const scope$ = this.characteristic_kind_scope_$
        if (!scope$ || this.characteristic_kind_subscription_$) return
        const inputs$ = this.form$.createMaterializedItems_$(sys_ui_f_field_input)
        const Primary$ = inputs$['DynamicView' + this.name$ + 'CharacteristicKind$']
        const values$ = this.characteristic_match_values_$ ??= Object.create(null)
        let kind$ = this.selected_characteristic_kind_$()
        let filtersSignature$ = JSON.stringify(kind$ ? this.selected_characteristic_filters_$() : undefined)
        const matches$ = scope$.matches$.map(field$ => {
            const id$ = String(metadataFieldId$(field$))
            values$[id$] ??= sys_ui_characteristic_value_draft.adjust_value$()
            const Input$ = inputs$['DynamicView' + this.name$ + 'CharacteristicMatch' + id$ + '$']
            Input$.enabled$ = !!kind$
            return {id$, Input$, field$, path$: this.path$.characteristic_match_values_$[id$].value$}
        })
        this.characteristic_kind_control_$ = <><Primary$ title$={scope$.title$} data_path$={this.path$.characteristic_kind_$}
            type_restriction$={scope$.type$} choice_button$ clear_button$ open_button$={false} />
            {matches$.map(({id$, Input$, field$, path$}) =>
                <Input$ key={id$} title$={field$.description$ || field$.name$} data_path$={path$}
                    type_restriction$={field$.value_type$ as Md_persistent} choice_button$ clear_button$ open_button$={false} />)}</>
        this.characteristic_kind_subscription_$ = this.form$.use$(this.path$.characteristic_kind_$, ...matches$.map(match$ => match$.path$))(() => {
            const nextKind$ = this.selected_characteristic_kind_$()
            if (nextKind$ !== kind$) {
                kind$ = nextKind$
                for (const {id$, Input$} of matches$) {
                    values$[id$].value$ = null
                    Input$.enabled$ = !!kind$
                }
            }
            const nextFiltersSignature$ = JSON.stringify(kind$ ? this.selected_characteristic_filters_$() : undefined)
            const unchanged$ = nextFiltersSignature$ === filtersSignature$ &&
                kind$ === this.active_characteristic_kind_$ &&
                nextFiltersSignature$ === JSON.stringify(this.active_characteristic_filters_$) &&
                !this.deferred_capabilities_$ && !this.characteristic_capabilities_request_$
            filtersSignature$ = nextFiltersSignature$
            if (unchanged$) return
            void this.refresh_characteristic_list_$().catch(error$ => {
                this.load_state_$ = "error"
                this.load_error_$ = error$
                this.update_$()
                this.update_search_additions_$()
            })
        })
    }

    private discard_unavailable_characteristic_conditions_$(fields$: readonly q_available_field[]) {
        const keys$ = new Set(fields$.map(field$ => qFieldKey$(field$.field$)))
        const unavailable$ = (field$: q_field | undefined) =>
            !!field$?.characteristic_binding$ && !keys$.has(qFieldKey$(field$))
        const settings$ = this.data_path$.settings$?.firstRow
        if (settings$?.filter$) for (const row$ of [...settings$.filter$.items$.iterate(true)]) {
            const item$ = row$[STORE_PATH].filter_item$
            if (item$ && dynamicViewFilterFields$(item$).some(unavailable$)) row$.delete()
        }
        if (settings$?.order$) for (const row$ of [...settings$.order$.items$.iterate(true)]) {
            if (unavailable$(row$[STORE_PATH].order_item$?.field$)) row$.delete()
        }
        const search$ = this.search_state_$.applied$
        for (const condition$ of [...search$.conditions$.iterate()]) {
            if (unavailable$(condition$.field$)) this.remove_search_condition_$(condition$)
        }
        if (unavailable$(search$.field$)) {
            this.search_state_$.text$ = ""
            this.search_state_$.applied$ = q_search.adjust_value$({
                conditions$: [...this.search_state_$.applied$.conditions$.iterate()].map(condition$ => condition$.as_input_$()),
            })
        }
        if (unavailable$(this.search_state_$.selected$)) {
            this.search_state_$.editor_open$ = false
            this.search_state_$.selected$ = this.search_fields_$[0]?.field$ ?? q_field.adjust_value$()
        }
    }

    load_characteristic_capabilities_$() {
        if (!this.has_characteristic_columns_$()) {
            delete this.deferred_capabilities_$
            return
        }
        const view$ = this.data_path$
        const table$ = view$.main_table$!
        if (!this.acquisition_visible_$()) {
            this.deferred_capabilities_$ = true
            delete this.characteristic_capabilities_request_$
            delete this.capabilities_continuation_$
            this.defer_acquisition_$(false)
            return
        }
        const generation$ = this.mount_generation_$ ?? 0
        const kind$ = this.selected_characteristic_kind_$()
        const filters$ = kind$ ? this.selected_characteristic_filters_$() : undefined
        const signature$ = JSON.stringify([generation$, kind$, filters$])
        const pending$ = this.characteristic_capabilities_request_$
        if (pending$?.signature$ === signature$) return pending$.operation$
        const root$ = metadataTypeRoot$(table$)
        const field$ = q_dynamic_view_api_req.fields_$
        const operation$ = fetchPost<Record<string, unknown>>("runtime/view", {
            [field$.view$.code$]: field$.view$.valueToJSON$(view$.ref$, "0"),
            [field$.columns$.code$]: [],
            [field$.filter$.code$]: {},
            [field$.order$.code$]: {},
            [field$.search$.code$]: {},
            [field$.characteristic_capabilities$.code$]: true,
            ...kind$ ? {[field$.characteristic_kind$.code$]: kind$} : {},
            ...filters$ ? {[field$.characteristic_filters$.code$]: filters$} : {},
        }, configurationRequestContext$(table$), this.form$.lifetime_signal_$).then(response$ => {
            if (this.characteristic_capabilities_request_$?.operation$ !== operation$ || generation$ !== (this.mount_generation_$ ?? 0) ||
                this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return false
            if (response$.ok !== 1) throw operationResponseError$(response$, "Characteristic capability request failed")
            const entries$ = response$[q_dynamic_view_api_res.fields_$.characteristic_capabilities$.code$]
            if (!Array.isArray(entries$)) throw new Error("Characteristic capability response must contain an array")
            const metadataType$ = (id$: string, base$: Md_root) => {
                if (!/^(1)?[0-9a-f]{4}$/.test(id$)) throw new Error("Invalid characteristic metadata type id")
                const suffix$ = Number.parseInt(id$.slice(-4), 16)
                return metadataTypeByCode$(suffix$ >= 0x8000 ? suffix$ - 0x10000 : suffix$, base$, root$)
            }
            const wireScope$ = response$[q_dynamic_view_api_res.fields_$.characteristic_kind_scope$.code$]
            let scope$: CharacteristicListScope$ | undefined
            if (wireScope$ !== undefined) {
                if (!wireScope$ || typeof wireScope$ !== "object" || !("field" in wireScope$) || !("type" in wireScope$) ||
                    typeof wireScope$.field !== "string" || !/^-?[1-9][0-9]*$/.test(wireScope$.field) || typeof wireScope$.type !== "string") {
                    throw new Error("Invalid characteristic kind capability")
                }
                const type$ = metadataType$(wireScope$.type, md_catalog) as typeof md_catalog
                const kindField$ = valuesIncludingInherited(table$.fields_$).find(field$ => metadataFieldId$(field$) === Number(wireScope$.field))
                if (!(kindField$ instanceof attr_ref || kindField$ instanceof attr_standard) || kindField$.value_type$ !== type$) {
                    throw new Error("Characteristic kind capability does not match the object field")
                }
                if (!("matches" in wireScope$) || !Array.isArray(wireScope$.matches) ||
                    new Set([Number(wireScope$.field), ...wireScope$.matches]).size !== wireScope$.matches.length + 1) {
                    throw new Error("Invalid characteristic selector fields")
                }
                const matches$ = wireScope$.matches.map((id$: unknown) => {
                    const field$ = valuesIncludingInherited(table$.fields_$).find(field$ => metadataFieldId$(field$) === id$)
                    if (!(field$ instanceof attr_ref || field$ instanceof attr_standard) ||
                        !(field$.value_type$?.prototype instanceof md_enum || field$.value_type$?.prototype instanceof md_catalog)) {
                        throw new Error("Characteristic selector is unavailable on the object")
                    }
                    return field$
                })
                scope$ = {type$, title$: kindField$.description$ || kindField$.name$, matches$}
            }
            const fields$ = entries$.map(entry$ => {
                if (!entry$ || !Number.isSafeInteger(entry$.binding) || entry$.binding < 1 ||
                    typeof entry$.reference !== "string" || typeof entry$.title !== "string" ||
                    typeof entry$.type_id !== "string" || typeof entry$.plan !== "string") {
                    throw new Error("Invalid characteristic capability response field")
                }
                const plan$ = metadataType$(entry$.plan, md_characteristic_type_plan) as typeof md_characteristic_type_plan
                const definition$ = sys_characteristic_definition_ref.adjust_value$(
                    strictPersistentGuidForType$(plan$, entry$.reference, "Characteristic definition"), root$)
                const type$ = metadataType$(entry$.type_id, md_root)
                return q_available_field.adjust_value$({title$: entry$.title, value_type$: type$,
                    field$: {path$: [-1], characteristic_binding$: entry$.binding, characteristic_definition$: definition$}}, root$)
            })
            const previous$ = view$.characteristic_fields_$
            const scopeChanged$ = this.characteristic_kind_scope_$?.type$ !== scope$?.type$
            this.characteristic_kind_scope_$ = scope$
            this.active_characteristic_kind_$ = kind$
            this.active_characteristic_filters_$ = filters$
            delete this.deferred_capabilities_$
            if (!scopeChanged$ && previous$?.length === fields$.length && previous$.every((field$, index$) =>
                qFieldKey$(field$.field$) === qFieldKey$(fields$[index$].field$) &&
                field$.title$ === fields$[index$].title$ && field$.value_type$ === fields$[index$].value_type$)) return true
            view$.characteristic_fields_$ = fields$
            if (this.view_initialized_$) {
                delete this.effective_fields_$
                delete this.request_fields_$
                delete this.appearance_plan_$
                delete this.appearance_columns_$
                this.initialize_auto_columns_$(true)
                this.discard_unavailable_characteristic_conditions_$(fields$)
                this.reconcile_browser_columns_$?.()
            }
            return true
        }).catch(error$ => {
            if (this.characteristic_capabilities_request_$?.operation$ !== operation$ || generation$ !== (this.mount_generation_$ ?? 0) ||
                this.window_disposed_$ || this.form$.lifetime_signal_$.aborted) return false
            this.deferred_capabilities_$ = true
            throw error$
        }).finally(() => {
            if (this.characteristic_capabilities_request_$?.operation$ === operation$) delete this.characteristic_capabilities_request_$
        })
        this.characteristic_capabilities_request_$ = {signature$, operation$}
        return operation$
    }

    initialize_view_$() {
        if (this.form$.lifetime_signal_$.aborted) {
            this.dispose_window_$()
            return
        }
        if (this.window_disposed_$ || this.remount_load_pending_$) {
            this.window_disposed_$ = false
            delete this.remount_load_pending_$
            void this.load_$().catch(error$ => console.error("Dynamic View remount failed", error$))
        }
        this.form_dispose_$ ??= this.form$.on_dispose_$(() => this.dispose_window_$())
        this.acquisition_subscription_$ ??= this.form$.use$(this.path$.acquisition_resume_revision_$)(() => {
            if (this.acquisition_resume_revision_$) this.resume_acquisition_$()
        })
        this.initialize_characteristic_kind_control_$()
        if (this.view_initialized_$) {
            return
        }
        if (!dynamicViewSourceParent$(this.data_path$) ||
            this.representation$ !== ui_enum_table_representation.tree$ &&
            this.representation$ !== ui_enum_table_representation.list$)
            this.representation$ = ui_enum_table_representation.list$
        this.initialize_auto_columns_$()
        this.initialize_search_$()
        this.view_initialized_$ = true
        this.initialize_source_$()
    }

    render$() {
        this.depend_on_table_layout_$()
        return <MaterializedDynamicViewJSX item$={this}/>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Form Dynamic View"} as const satisfies SpecStatic<Sys_ui_f_dynamic_view>),
        instanceFields$: () => ({update_on_data_change$: {role: attr_memory, type: ui_enum_update_on_data_change}, search_state_$: {role: attr_memory, type: q_search_ui_state}, search_enabled$: {role: attr_scalar_ref_union, type: sys_bool_null}, automatic_object_commands$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 1}, before_initial_load$: {role: attr_event, type: null, code$: 2}, characteristic_kind_$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, code$: 3},
            characteristic_match_values_$: {role: attr_unknown, type: null, code$: 4, stored_data$: true},
            on_create_object$: {role: attr_event, type: null, code$: 5}} as const satisfies SpecFields<Sys_ui_f_dynamic_view>),
    } as const satisfies MdModelClassSpec<Sys_ui_f_dynamic_view>)
}
