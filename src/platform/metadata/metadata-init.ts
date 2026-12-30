import {documentRecordModes$} from "./document-records"
import "src/platform/query/report-metadata"
import {folderCatalog$} from "src/platform/metadata/hierarchy"
import {sys_ui_find_references, sys_ui_delete_marked_objects, sys_ui_reference_settings} from "src/platform/ui/form/reference-forms";
import {AnyStringRecord, STORE_PATH, STR_conf_mode_$, STR_ref_guid_$} from "src/platform/core/constants";
import {assign, createObject, defineOwnPropertyValues, defineOwnSymbolObjectStorage, defineProperty, freeze, freezeAll, getPrototypeOf, hasOneOfOwn, isNumber, keys} from "src/platform/core/helpers";
import {validateIndependentInfoRegister$} from "src/platform/metadata/independent-info-register";
import {validateChartOfAccounts$} from "src/platform/metadata/accounting-register"
import type {MetadataScope$} from "src/platform/metadata/metadata"
import {validateRecorderRegister$} from "src/platform/metadata/recorder-register";
import {validateApiServices$} from "src/platform/metadata/api-contract";
import {validateChoicePolicy$} from "src/platform/runtime/choice-parameters";
import {validateNumberQualifier$} from "src/platform/metadata/impl-metadata";
import {assertNoEnumPresentationTemplate$, persistentRepresentation$, preparePresentationPlan$} from "src/platform/metadata/metadata-representations";
import {AttributeFormMap, ScalarTypeMap} from "src/platform/metadata/maps-impl";
import {
    type Attr_collection_list,
    standardFieldRequiredByDefault$,
    validateRequiredField$,
    type attr_field,
    attr_collection_list,
    attr_standard,
    type Md_form,
    md_form,
    type Md_object,
    md_memory_object,
    md_object_with_empty,
    md_persistent,
    md_catalog,
    md_document,
    md_characteristic_type_plan,
    md_chart_of_accounts,
    md_enum,
    md_settings,
    md_info_register,
    md_independent_info_register,
    md_accumulation_register,
    md_turnover_register,
    md_accounting_register,
    md_metadata,
    md_temporal,
    md_number,
    md_root,
    type Md_root,
    registeredSysTypes,
    isSharedScalar$,
    sys_enum,
    sys_temporal_kind,
    value_list_item_any,
} from "src/platform/metadata/metadata";
import {FormLoader} from "src/platform/ui/form/runtime-form";
import {getRef$, hydrateRefTargetFields$, ownCanonicalSingletonFields$, persistentReferenceTypeCode$, type Ref, refTarget$} from "src/platform/runtime/impl-ref";
import {attrFieldGetDescriptor} from "src/platform/metadata/impl-attr";
import {sys_ui_form_command} from "src/platform/ui/model/ui-items";
import {app_manager} from "src/platform/runtime/app-manager";
import {initRoutePath$} from "src/platform/metadata/metadata-routes";
import {
    sys_ui_about, sys_ui_all_functions,
    sys_ui_collection_view,
    sys_ui_default_list,
    sys_ui_development_account,
    sys_ui_do_query_box,
    sys_ui_memory_object_properties,
    sys_ui_type_choice,
} from "src/platform/ui/form/system-forms";
import {sys_ui_recalculate_totals} from "src/platform/ui/form/register-totals";

let rootInitialized = false;

export function initRootMetadata() {
    if (rootInitialized) return
    rootInitialized = true;
    app_manager.standard_forms_$ = {
        sys_ui_find_references,
        sys_ui_delete_marked_objects,
        sys_ui_recalculate_totals,
        sys_ui_about,
        sys_ui_all_functions,
        sys_ui_reference_settings,
        sys_ui_default_list,
        ...(__IS_DEV__ ? {sys_ui_development_account} : {}),
        sys_ui_do_query_box,
        sys_ui_memory_object_properties,
        sys_ui_collection_view,
        sys_ui_type_choice,
    }
    initMetadata(md_root, false, registeredSysTypes)
}

/** The site entry point receives a restricted projection. All authoring callers default to the full contract. */
export function initSiteMetadata$(root$: Md_root, injectedChildren$: readonly Md_root[] = []) {
    initMetadata(root$, false, injectedChildren$, null, "site")
}

export function initMetadata(
    root$: Md_root,
    confMode = false,
    injectedChildren$: readonly Md_root[] = [],
    parent$: Md_root | null = null,
    scope$: MetadataScope$ = "configuration",
) {
    initRootMetadata()
    const children: Md_root[] = [root$]
    const parents: (Md_root | null)[] = [parent$]
    const collected$ = new Set<Md_root>()
    for (let index$ = 0; index$ < children.length; index$++) {
        const md = children[index$]
        if (__IS_DEV__ && collected$.has(md)) throw new Error(`duplicate or cyclic child ${md.name}: ${root$.name}`)
        if (__IS_DEV__) collected$.add(md)
        if (__IS_DEV__ && md.spec_$.children$ === 1) {
            throw new Error(`Metadata class is already initialized: ${md.name}; root: ${root$.name}`)
        }
        const declaredChildren$ = md.spec_$.children$?.() ?? []
        if (__IS_DEV__ && !Array.isArray(declaredChildren$)) throw new Error(`invalid children$ block: ${md.name}`)
        const directChildren$ = md === root$ && injectedChildren$.length
            ? [...declaredChildren$, ...injectedChildren$]
            : declaredChildren$
        for (const child$ of directChildren$) {
            if (__IS_DEV__&&(child$ === md || typeof child$ !== "function" || !(child$.prototype instanceof md_root))) {
                throw new Error(`invalid child ${child$?.name ?? String(child$)}: ${md.name}`)
            }
            children.push(child$)
            parents.push(md)
        }

        md.spec_$.children$ = 1
        if (__IS_DEV__) md.spec_$.children_step1$ = directChildren$
        defineOwnPropertyValues(md, {children: directChildren$, parent_$: parents[index$]})
        if (!__IS_DEV__ || !confMode) freeze(directChildren$)
    }

    for (const key in children) init1(children[key], confMode)
    for (const key in children) init2(children[key], confMode)
    const initialTypeCount$ = children.length
    for (let index$ = 0; index$ < initialTypeCount$; index$++) {
        init3(children[index$], confMode, children)
    }
    for (const key in children) init4(children[key], confMode, root$)
    for (const key in children) init5(children[key], confMode)
    for (const key in children) initPredefinedValues$(children[key], confMode, scope$)
    validateApiServices$(root$);
    for (const key in children) init6(children[key], confMode, scope$)
}

export function init4(md: Md_root, confMode: boolean, root$?: Md_root) {
    const {spec_$, prototype} = md
    const owner$ = (prototype instanceof md_form) ? (md as Md_form).owner$ : undefined
    const staticFieldValues$ = spec_$.staticFieldValues$?.() ?? {}
    if (md === md_number || prototype instanceof md_number) {
        validateNumberQualifier$(staticFieldValues$.digit_count$, "digit_count$", md.name)
        validateNumberQualifier$(staticFieldValues$.precision$, "precision$", md.name)
    }
    for (const key in staticFieldValues$) {
        const field$ = (md.static_fields_$ as AnyStringRecord)[key]
        if (field$?.frozen$ === true) (md as any)[STORE_PATH][key] = staticFieldValues$[key]
        else (md as AnyStringRecord)[key] = staticFieldValues$[key]
        if (staticFieldValues$[key] === true && key in {main_folder_form$: 1, main_folder_choice_form$: 1} && !folderCatalog$(owner$))
            throw new Error(`Folder form requires a catalog with folders: ${md.name}`)
        if (owner$ && staticFieldValues$[key] === true && md_form.isOwnerFormRole_$(key)) {
            if (owner$.prototype instanceof md_memory_object && !(key in {main_object_form$: 1})) {
                throw new Error(`Memory object owners support only main_object_form$: ${md.name}`)
            }
            if (key in owner$) {
                const existing$ = (owner$ as AnyStringRecord)[key] as Md_form | undefined
                if (existing$ && existing$ !== md && !confMode) {
                    const role$ = md_form.main_form_roles_$[key as keyof typeof md_form.main_form_roles_$]
                    throw new Error(`${owner$.name}.${role$}: conflicting default forms ${existing$.name} and ${md.name}`)
                }
                if (!existing$) owner$[STORE_PATH][key] = md
            }
        }
        if (root$ && prototype instanceof md_form && staticFieldValues$[key] === true &&
            key in md_form.default_report_form_roles_$) {
            const existing$ = (root$ as AnyStringRecord)[key] as Md_form | undefined
            if (existing$ && existing$ !== md && !confMode) {
                throw new Error(`${root$.name}.${key}: conflicting default report forms ${existing$.name} and ${md.name}`)
            }
            if (!existing$) root$[STORE_PATH][key] = md
        }

    }
    if ((md === md_temporal || md.prototype instanceof md_temporal) &&
        (staticFieldValues$ as AnyStringRecord).mode$ === undefined) {
        (md as AnyStringRecord).mode$ = sys_temporal_kind.date_time$
    }
    if (prototype instanceof md_document) {
        const modes$ = documentRecordModes$(staticFieldValues$)
        const document$ = md as AnyStringRecord
        document$.register_records_deletion$ = modes$.deletion
        document$.register_records_writing_on_post$ = modes$.writing
    }
    const registerMetadata$ = md as Md_root & {route_path$: string}
    if ((md.prototype instanceof md_info_register ||
        md.prototype instanceof md_independent_info_register ||
        md.prototype instanceof md_accumulation_register ||
        md.prototype instanceof md_turnover_register ||
        md.prototype instanceof md_accounting_register) && !registerMetadata$.route_path$) {
        registerMetadata$.route_path$ = "-"
    }
    initRoutePath$(md)
    if (__IS_DEV__) (md as AnyStringRecord).name$ = md.name
    spec_$.staticFieldValues$ = 1
    if (__IS_DEV__) spec_$.staticFieldValues_step4$ = staticFieldValues$
}

/** All type qualifiers and scalar implementations must be ready before filling values. */
function settingsInitialValues$(md$: Md_root) {
    const values$ = md$.spec_$.values$?.() ?? {}
    if (md$.prototype instanceof md_settings) {
        if (!keys(values$).length) values$.value$ = {}
        if (keys(values$).length !== 1) throw new Error(`${md$.name}: Settings requires exactly one value`)
    }
    return values$
}

export function initPredefinedValues$(md: Md_root, confMode: boolean, scope$: MetadataScope$ = "configuration") {
    const {values_$, spec_$, empty_value_$} = md
    const values$ = settingsInitialValues$(md)
    const isPersistent = md === md_persistent || md.prototype instanceof md_persistent
    const identityOnly$ = !__IS_DEV__ && (md.prototype instanceof md_catalog || md.prototype instanceof md_characteristic_type_plan || md.prototype instanceof md_chart_of_accounts || md.prototype instanceof md_settings)
    let processedEmpty$ = false
    const materializeFieldsBeforeFreeze$ = (object$: md_root) => {
        for (const key$ in object$.metadata_$.fields_$) void (object$ as AnyStringRecord)[key$]
    }
    for (const key in values$) {
        const value$ = (values_$ as AnyStringRecord)[key]
        // Normalize through ordinary descriptors before the privileged canonical-cache fill.
        const object = isPersistent ? md.adjust_value$() as AnyStringRecord : value$

        if (scope$ === "site" && md.prototype instanceof md_chart_of_accounts &&
            Object.keys(values$[key]).some(name$ => !Object.hasOwn({ref$: 1}, name$))) {
            throw new Error(`${md.name}.${key}: projected accounts may contain only a reference`)
        }
        const json = identityOnly$ ? {} : values$[key]
        if ((md.fields_$ as AnyStringRecord).predefined_name$) object[STORE_PATH].predefined_name$ = key
        for (const jsonKey in json) {
            if ((isPersistent || md.prototype instanceof md_settings) && jsonKey in {ref$: 1}) continue
            const field$ = (md.fields_$ as AnyStringRecord)[jsonKey]
            if (field$?.frozen$ === true) {
                // Normalize the detached payload with the ordinary descriptor; do not unlock committed metadata.
                const detachedField$ = createObject(getPrototypeOf(field$))
                defineProperty(detachedField$, STORE_PATH, {value: {...field$[STORE_PATH], frozen$: false}})
                attrFieldGetDescriptor.call(detachedField$).set!.call(object, json[jsonKey])
            }
            else object[jsonKey] = json[jsonKey]
        }
        if (__IS_DEV__ && md.prototype instanceof md_settings && (confMode || !Object.hasOwn(values$[key], Reflect.ownKeys({ref$: 1})[0]))) object[STORE_PATH].description$ = md.description$
        const target$ = isPersistent ? refTarget$(value$) : object
        if (isPersistent) {
            hydrateRefTargetFields$(value$, Object.entries(object[STORE_PATH])
                .filter(([name$]) => !(name$ in {ref$: 1}))
                .map(([name$, value$]) => ({name$, value$})))
        } else ownCanonicalSingletonFields$(target$)
        if (!__IS_DEV__ || !confMode) {
            materializeFieldsBeforeFreeze$(target$)
            if (!isPersistent) freeze(target$[STORE_PATH])
        }
        if (value$ === empty_value_$) {
            processedEmpty$ = true
            if (isPersistent && (!__IS_DEV__ || !confMode)) freeze(target$[STORE_PATH])
        }
    }
    {
        const emptyTarget$ = (
            isPersistent ? refTarget$(empty_value_$ as Ref<md_persistent>) : empty_value_$
        ) as (md_root & {readonly [STORE_PATH]: AnyStringRecord}) | null | undefined
        // A composite metadata choice may use an enum member as its default. Its declaring type owns initialization.
        if (!processedEmpty$ && emptyTarget$?.[STORE_PATH] && emptyTarget$.metadata_$ === md) {
            if (!isPersistent) ownCanonicalSingletonFields$(emptyTarget$)
            if (!__IS_DEV__ || !confMode) {
                materializeFieldsBeforeFreeze$(emptyTarget$)
                freeze(emptyTarget$[STORE_PATH])
            }
        }
    }
    const commands$ = spec_$.commands$?.() ?? {}
    if (__IS_DEV__ && keys(commands$).length && !md.commands_$) {
        throw new Error(`missing commands_$ map: ${md.name}`)
    }
    for (const key in commands$) {
        const command$ = sys_ui_form_command.adjust_value$(commands$[key])
        defineOwnPropertyValues(md.commands_$!, {[key]: command$}, true, true, true)
        if (!__IS_DEV__ || !confMode) {
            materializeFieldsBeforeFreeze$(command$)
            freeze((command$ as any)[STORE_PATH])
        }
    }
    if (md.commands_$ && (!__IS_DEV__ || !confMode)) freeze(md.commands_$)
    spec_$.commands$ = 1;
    if (__IS_DEV__) {
        spec_$.values_step4$ = values$
        spec_$.commands_step4$ = commands$
    }
    freezeAll(spec_$)
}

export function init6(md: Md_root, confMode: boolean, scope$: MetadataScope$ = "configuration") {
    if (isSharedScalar$(Object.getPrototypeOf(md))) throw new Error("A shared scalar cannot have configuration subtypes")
    if (md === md_enum || md.prototype instanceof md_enum) {
        assertNoEnumPresentationTemplate$((md as typeof md_enum).presentation_template$, md.name$ || md.name)
    }
    // A newly created configurator type has code 0 and no fields yet; save validation remains strict.
    validateIndependentInfoRegister$(md, undefined, confMode)
    if (!(md.prototype instanceof md_independent_info_register)) {
        for (const field$ of Object.values(md.fields_$ ?? {})) {
            if (field$.main_filter$ != null) throw new Error(md.name + "." + field$.name$ + ": main_filter$ requires an independent register dimension")
            if (field$.master$ === true) throw new Error(`${md.name}.${field$.name$}: master$ is allowed only on md_independent_info_register dimensions`)
        }
    }
    if (!confMode || md.code$ !== 0) {
        validateChartOfAccounts$(md, undefined, scope$)
        validateRecorderRegister$(md, undefined, scope$)
    }
    for (const field$ of Object.values(md.fields_$ ?? {})) {
        validateRequiredField$(field$, md)
        validateChoicePolicy$(field$, md)
    }
    const {[STORE_PATH]: storage} = (md as any)
    if ((md as typeof md_persistent).to_string$ === persistentRepresentation$ ||
        (md as typeof md_persistent).presentation_template$ != null) preparePresentationPlan$(md)
    if (!__IS_DEV__ || !confMode) {
        // Materialize inherited defaults before freezing, as for predefined values.
        for (const key$ in md.static_fields_$) void (md as AnyStringRecord)[key$]
        freeze(storage)
    }
}

export function init5(md: Md_root, confMode: boolean) {
    const initImpl = (md.adjust_value$ as AnyStringRecord | undefined)?.impl_$
    if (initImpl) {
        const impl = initImpl.call(md)
        ;((md as any)[STORE_PATH] as AnyStringRecord).impl_$ = impl
        freeze(impl)
    }
}

export function createListRowClass$(
    field$: Attr_collection_list,
    valueType$: Md_root,
    confMode$: boolean,
    initializedTypes$: Md_root[],
    choice_folders_and_items$?: attr_field["choice_folders_and_items$"],
): Md_root {
    class list_row extends value_list_item_any {
        static spec_$: any = {
            staticFieldValues$: () => ({description$: "List item"}),
            instanceFields$: () => ({value$: {role: field$.value_role$, type: valueType$, description$: "Value", ...(choice_folders_and_items$ && {choice_folders_and_items$})}}),
        }
    }
    init1(list_row, confMode$)
    init2(list_row, confMode$)
    init3(list_row, confMode$, initializedTypes$)
    initializedTypes$.push(list_row)
    return list_row
}
const autoFrozenFieldNames$ = {predefined_name$: 1, ref$: 1, version$: 1}
export function init3(md: Md_root, confMode: boolean, initializedTypes$: Md_root[]) {
    const {spec_$, prototype} = md
    const declaredInstanceFields$ = spec_$.instanceFields$?.() ?? {}
    const persistentDescendant$ = md !== md_persistent && md.prototype instanceof md_persistent
    if (__IS_DEV__ && persistentDescendant$ && Object.hasOwn(declaredInstanceFields$, Reflect.ownKeys({ref$: 1})[0])) {
        throw new Error(`${md.name} must not declare kernel field ref$`)
    }
    const instanceFields$ = persistentDescendant$
        ? {ref$: {role: attr_standard, type: md}, ...declaredInstanceFields$}
        : declaredInstanceFields$
    const staticFields$ = spec_$.staticFields$?.() ?? {}
    const superClass = getPrototypeOf(md);
    const superFields = superClass.fields_$ || null;
    if (__IS_DEV__ && md !== md_root && !superFields) {
        throw new Error(`missing fields_$ in ${md.name} super class ${superClass.name}`)
    }
    const fields_$ = createObject(superFields) as AnyStringRecord

    const superStaticFields = superClass.static_fields_$ || null;
    if (__IS_DEV__ && md !== md_root && !superStaticFields) {
        throw new Error(`missing static_fields_$ in ${md.name} super class ${superClass.name}`)
    }
    const static_fields_$ = createObject(superStaticFields) as AnyStringRecord
    const superCommands$ = superClass.commands_$ || null
    const commands_$ = spec_$.commands$ || superCommands$
        ? createObject(superCommands$)
        : undefined
    defineOwnPropertyValues(md, commands_$ ? {fields_$, static_fields_$, commands_$} : {fields_$, static_fields_$})

    for (const key in staticFields$) {
        const {role, type, ...raw_json_$} = staticFields$[key];
        const attr = static_fields_$[key] = role.adjust_value$()
        const value_type$ = role.prototype instanceof attr_collection_list
            ? createListRowClass$(role, type, confMode, initializedTypes$, raw_json_$.choice_folders_and_items$)
            : type
        if (!confMode && key in autoFrozenFieldNames$) attr[STORE_PATH].frozen$ = true
        assign(attr[STORE_PATH], {value_type$, name$: key})
        if (Object.isFrozen(getPrototypeOf(attr))) assign(attr, raw_json_$)
        else assign(attr[STORE_PATH], raw_json_$)
        defineProperty(md, key, attr.getDescriptor$());
    }

    for (const key in instanceFields$) {
        const {role, type, ...raw_json_$} = instanceFields$[key];
        // A nullable Boolean descriptor can coerce a malformed source value
        // before the field/owner validation runs.
        if (raw_json_$.deny_incomplete_values$ != null && typeof raw_json_$.deny_incomplete_values$ !== "boolean")
            throw new Error(`${md.name}.${key}: deny_incomplete_values$ requires a Boolean`)
        const attr = role.adjust_value$()
        defineOwnPropertyValues(fields_$, {[key]: attr}, false, true, !!(__IS_DEV__ && confMode))
        const value_type$ = role.prototype instanceof attr_collection_list
            ? createListRowClass$(role, type, confMode, initializedTypes$, raw_json_$.choice_folders_and_items$)
            : type
        if (!confMode && key in autoFrozenFieldNames$) attr[STORE_PATH].frozen$ = true
        assign(attr[STORE_PATH], {value_type$, name$: key})
        if (Object.isFrozen(getPrototypeOf(attr))) assign(attr, raw_json_$)
        else assign(attr[STORE_PATH], raw_json_$)
        // The configurator edits Auto / Yes / No. Resolve Auto only for the running application.
        if (!confMode && attr instanceof attr_standard && attr[STORE_PATH].required$ == null && standardFieldRequiredByDefault$(md, key)) {
            attr[STORE_PATH].required$ = true
        }
        defineProperty(prototype, key, {...attr.getDescriptor$(), configurable: __IS_DEV__ && confMode});
    }

    if (__IS_DEV__ && confMode) freezeAll(md, static_fields_$)
    else freezeAll(md, prototype, fields_$, static_fields_$);
    spec_$.staticFields$ = 1;
    spec_$.instanceFields$ = 1;
    if (__IS_DEV__) {
        spec_$.staticFields_conf$ = staticFields$
        spec_$.instanceFields_conf$ = instanceFields$
    }
}

export function init2(md: Md_root, confMode: boolean) {
    const {spec_$, prototype} = md
    const static$ = spec_$.static$?.() ?? {}
    const instance$ = spec_$.instance$?.() ?? {}

    defineOwnPropertyValues(prototype, instance$) //instance$ can have reference to values$
    // Only the configurator can replace the field lists, including those
    // of a new class with no binding yet. Runtime descriptors stay read-only.
    const editable$ = __IS_DEV__ && confMode && prototype instanceof md_chart_of_accounts
        ? ["accounting_flags_$", "ext_dimension_accounting_flags_$"]
        : __IS_DEV__ && confMode && prototype instanceof md_accounting_register ? ["accounting_binding_$"] : []
    if (editable$.length) {
        const other$: Record<string, unknown> = {...static$}
        for (const key$ of editable$) {
            let value$ = other$[key$]
            delete other$[key$]
            defineProperty(md, key$, {get: () => value$, set: (next$: unknown) => { value$ = next$ }})
        }
        defineOwnPropertyValues(md, other$)
    } else defineOwnPropertyValues(md, static$)
    // Configurable forms bind render_form_$ through static$ in this phase.
    if (hasOneOfOwn(md, {render_form_$: 1})) {
        defineOwnPropertyValues(md, FormLoader(md as Md_form | Md_object))
    }
    if (hasOneOfOwn(md, {attribute_form_$: 1})) {
        (md as any).attribute_form_$ = (AttributeFormMap as any)[(md as any).attribute_form_$]
    }
    spec_$.static$ = 1;
    spec_$.instance$ = 1;
    if (__IS_DEV__) {
        spec_$.static_step2$ = static$
        spec_$.instance_step2$ = instance$
    }
}

export function init1(md: Md_root, confMode: boolean) {
    const {spec_$, prototype, [STORE_PATH]: STORE} = defineOwnSymbolObjectStorage(md)
    STORE.type_default_width_runtime_$ = {cache$: new Map()}
    STORE.presentation_runtime_$ = {}
    if (md === md_metadata || prototype instanceof md_metadata) (md as typeof md_metadata).initialize_configuration_runtime_$()
    if (__IS_DEV__) STORE[STR_conf_mode_$] = confMode
    const values$ = settingsInitialValues$(md)
    const types$ = spec_$.types$?.()
    if (types$) {

        const union_types_$: AnyStringRecord = {types_$: types$}
        for (const key in ScalarTypeMap) union_types_$[key] = (ScalarTypeMap as AnyStringRecord)[key].array ? [] : undefined
        for (const type of types$) {
            let found = false
            for (const key in ScalarTypeMap) {
                const {class: superClass, array} = (ScalarTypeMap as AnyStringRecord)[key]
                if (type === superClass || type.prototype instanceof superClass) {
                    if (array) union_types_$[key].push(type)
                    else {
                        if (__IS_DEV__ && union_types_$[key]) throw new Error(`duplicate union type ${key}: ${md.name}`);
                        union_types_$[key] = type
                    }
                    found = true
                    break
                }
            }
            if (__IS_DEV__ && !found ) throw new Error(`unsupported union type: ${md.name}.${type.name}`)
        }
        if (!__IS_DEV__ || !confMode) {
            for (const key in union_types_$) if (Array.isArray(union_types_$[key])) freeze(union_types_$[key])
            freeze(union_types_$)
            defineOwnPropertyValues(md, union_types_$)
        } else {
            for (const key in union_types_$) {
                STORE[key] = union_types_$[key]
                defineProperty(md, key, {
                    get(this: Md_root) { return (this as any)[STORE_PATH][key] },
                    set(this: Md_root, value$: unknown) { (this as any)[STORE_PATH][key] = value$ },
                })
            }
        }
    }
    spec_$.types$ = 1
    if (__IS_DEV__) {
        spec_$.types_step1$ = types$ ?? []
    }
    const isChildOfPersistent = prototype instanceof md_persistent
    const isPersistent = md === md_persistent || isChildOfPersistent
    const hasObjectEmpty$ = md === md_object_with_empty || prototype instanceof md_object_with_empty
    let empty_value_$: any
    let hasEmptyValue$ = false

    if (hasObjectEmpty$) {
        hasEmptyValue$ = true
        empty_value_$ = md.adjust_value$();
        const objectStore = empty_value_$[STORE_PATH];
        if (isPersistent) {
            defineOwnPropertyValues(md, {instances_$: new Map<string, md_root>()})
            const ref$ = createObject(empty_value_$);
            const typeHex$ = (persistentReferenceTypeCode$(md, md.name) & 0xFFFF).toString(16).padStart(4, "0")
            defineProperty(ref$, STR_ref_guid_$, {
                value: `00000000-0000-0000-0000-00000000${typeHex$}`,
                enumerable: false,
            })
            objectStore.ref$ = ref$
            freezeAll(empty_value_$, ref$)
            empty_value_$ = ref$
        }
        freeze(empty_value_$)
        defineOwnPropertyValues(md, {empty_value_$})
    }

    if (hasObjectEmpty$) {
        let foundEmptyValueJson = false

        let maxRefId = 0;

        const getNextRef = () => {
            if (!maxRefId) {
                for (const key in values$) {
                    const ref = values$[key].ref$
                    if (isNumber(ref) && ref > maxRefId) { // TODO: validate MAX_PREDEFINED_REF$ before writing TypeScript.
                        maxRefId = ref;
                    }
                }
            }
            return ++maxRefId

        }

        for (const key in values$) {
            const {id$, ref$} = values$[key]
            const id_ref = isPersistent ? ref$ : id$;
            let value;
            if (hasEmptyValue$ && !foundEmptyValueJson && id_ref === 0) {
                foundEmptyValueJson = true;
                value = empty_value_$
            } else {
                // Reuse a standalone enum value obtained before application startup.
                const getter$ = prototype instanceof sys_enum && Object.getOwnPropertyDescriptor(md, key)?.get
                value = isPersistent ? getRef$(md as typeof md_persistent, ref$ || getNextRef())
                    : getter$ ? getter$.call(md) : md.adjust_value$();
            }
            values$[key] = value

        }

    } else {
        if (__IS_DEV__ && keys(values$).length) {
            throw new Error(`Only md_object_with_empty descendants can have values: ${md.name}`)
        }
    }

    defineOwnPropertyValues(defineOwnPropertyValues(md, values$), {values_$: values$, metadata_$: md})
    defineOwnPropertyValues(prototype, {metadata_$: md})
    freezeAll(values$)
}
