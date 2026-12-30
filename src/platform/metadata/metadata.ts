import {fieldAppliesToObject$, folderCatalog$, objectIsFolder$} from "./hierarchy"
import {accountingCodeOrder$} from "./accounting-values"
import type {RegisterRecordsDeletion$, RegisterRecordsWritingOnPost$} from "./document-records"
import type {ExchangePlanBinding$} from "./exchange-plan"
export type {ExchangePlanBinding$, ExchangePlanContentEntry$} from "./exchange-plan"
import type {ChoiceFixedInput$, ChoiceLinkInput$} from "src/platform/types/choice-parameters";
import {readConfigurationVersion$, sameConfigurationVersion$, type ConfigurationVersion$} from "src/platform/auth/configuration-version"
import {browserRuntimeRequest$, valuesIncludingInherited, type ConfigurationRequestContext$} from "src/platform/core/helpers"
import databaseOutline from "@iconify-icons/mdi/database-outline";
import formTextbox from "@iconify-icons/mdi/form-textbox";
import formatListBulleted from "@iconify-icons/mdi/format-list-bulleted";
import linkVariant from "@iconify-icons/mdi/link-variant";
import lightningBoltOutline from "@iconify-icons/mdi/lightning-bolt-outline";
import memory from "@iconify-icons/mdi/memory";
import numeric from "@iconify-icons/mdi/numeric";
import shapeOutline from "@iconify-icons/mdi/shape-outline";
import sourceMerge from "@iconify-icons/mdi/source-merge";
import tagMultipleOutline from "@iconify-icons/mdi/tag-multiple-outline";
import variableBox from "@iconify-icons/mdi/variable-box";
import fileTreeOutline from "@iconify-icons/mdi/file-tree-outline";
import alphabetical from "@iconify-icons/mdi/alphabetical";
import bookOpenOutline from "@iconify-icons/mdi/book-open-outline";
import clockTimeFourOutline from "@iconify-icons/mdi/clock-time-four-outline";
import codeJson from "@iconify-icons/mdi/code-json";
import cog from "@iconify-icons/mdi/cog";
import databaseArrowDown from "@iconify-icons/mdi/database-arrow-down";
import databaseSync from "@iconify-icons/mdi/database-sync";
import fileDocument from "@iconify-icons/mdi/file-document";
import folderPlayOutline from "@iconify-icons/mdi/folder-play-outline";
import fileTree from "@iconify-icons/mdi/file-tree";
import paletteOutline from "@iconify-icons/mdi/palette-outline"
import fileTableOutline from "@iconify-icons/mdi/file-table-outline";
import flaskOutline from "@iconify-icons/mdi/flask-outline";
import formSelect from "@iconify-icons/mdi/form-select";
import formatListChecks from "@iconify-icons/mdi/format-list-checks";
import playCircleOutline from "@iconify-icons/mdi/play-circle-outline";
import tableSearch from "@iconify-icons/mdi/table-search";
import toggleSwitchOutline from "@iconify-icons/mdi/toggle-switch-outline";
import vectorUnion from "@iconify-icons/mdi/vector-union";
import viewGridOutline from "@iconify-icons/mdi/view-grid-outline";
import web from "@iconify-icons/mdi/web";
import {assertMdJsonModeAvailable$, isMdTsSourceMode$, requireMdTsSourceContext$, type MdTsSourceContext$, type MdJsonMode, type MdModelClassSpec, type RU, type SpecFields, type SpecFixedFields, type SpecStatic, type SpecStaticFields, type SpecTypes, type SpecValues, type T, type U} from "src/platform/types/types"
import type {FormFieldRuntime, MetadataClass} from "src/platform/types/types-todo";
import {mdAlignUnion$, mdFormatUnion$, mdNewBoolean, mdNewInstance, mdNewNumber, mdNewString, mdNewTemporal, mdNewTemporalFormat$, mdNewUnion} from "src/platform/metadata/impl-metadata";
import {formatNumber$, parseNumberFormat$, formatTemporal$} from "src/platform/core/format";
import {attrFieldGetDescriptor, attrFieldToJSON$, metadataTypeByCode$, metadataTypeRoot$} from "src/platform/metadata/impl-attr";
import type {AnyStringRecord, DollarKey, Guid} from "src/platform/core/constants";
import {defineOwnSymbolObjectStorage, freeze} from "src/platform/core/helpers";
import type {JSX} from "react";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {STORE_PATH, standardAttributeName$, standardAttributeIds, STR_conf_mode_$, STR_ref_$, STR_ref_target_$} from "src/platform/core/constants";
import {copyRefOwnedValue$, getRef$, isRef$, isReadonlyPersistentReceiver$, type Ref, refTarget$} from "src/platform/runtime/impl-ref";
import type {md_dynamic_view} from "src/platform/query/dynamic-view";
import type {q_schema, Q_schema} from "src/platform/query/query-metadata";
import {AbstractMoJSX} from "src/platform/ui/form/FormJSX";
import {console_log} from "src/platform/auth/pre-helpers";
import type {sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {attr_list_wrapper, attr_table_wrapper, attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";
import {descriptionRepresentation$, persistentRepresentation$, presentationTemplateRepresentation$, siteRepresentation$, subsystemRepresentation$, valueListItemRepresentation$, type PresentationTemplate$, type PresentationRuntime$} from "src/platform/metadata/metadata-representations";
import {persistentObjectDelete$, persistentObjectWrite$, persistentReferenceGetObject$} from "src/platform/runtime/persistent-runtime-api";
import type {PersistentCharacteristicWrite$} from "src/platform/runtime/characteristic-object-runtime";
import type {Sys_ui_operation_result} from "src/platform/ui/contracts/types-ui-events";
import {mdNewBlob} from "src/platform/runtime/impl-blob";
import {createIndependentRegisterRecordManager$, independentRegisterExtreme$, independentRegisterCreate$, independentRegisterDelete$, independentRegisterLoad$, independentRegisterRequest$, independentRegisterUpdate$, sys_information_register_record_set, type IndependentRegisterFilter$, type IndependentRegisterSnapshot$} from "src/platform/runtime/independent-info-register-runtime";
import {accountingRecordKey$, sys_accounting_register_record_set, type AccountingRecordOperation$, type AccountingSelection$} from "src/platform/runtime/accounting-register-runtime"
import type {ConfigurationUpdatedEvent$, ConfigurationRuntimeState$} from "src/platform/runtime/configuration-version";

/// CORE METADATA CLASSES ///

export type Md_root = typeof md_root
export type TypeDefaultWidthRuntime$ = {
    readonly cache$: Map<string, unknown>
}
export class md_root {
    declare static readonly src_path_$?: string
    declare static readonly folder_$?: string
    declare static readonly parent_$: Md_root | null
    declare static readonly empty_value_$?: unknown
    declare static readonly values_$: Record<DollarKey, md_root>
    declare static readonly fields_$: Record<DollarKey, attr_field>
    declare static readonly static_fields_$: Record<DollarKey, attr_field>
    declare static readonly commands_$?: Record<DollarKey, sys_ui_form_command>
    declare readonly metadata_$: MetadataClass<Md_root>
    declare static readonly [STORE_PATH]: Record<string, unknown> & {type_default_width_runtime_$?: TypeDefaultWidthRuntime$; presentation_runtime_$?: PresentationRuntime$}

    constructor(...params: any[]) {
        defineOwnSymbolObjectStorage(this)
        freeze(this);
        const json = params[0] || {}
        for (const jsonKey in json) {
            let fieldName$ = jsonKey
            const id$ = parseInt(jsonKey)
            if (id$ < 0) {
                fieldName$ = standardAttributeName$(id$, this.metadata_$.fields_$) ?? jsonKey
            } else if (id$) {
                const fields$ = this.metadata_$.fields_$
                for (const name$ in fields$) {
                    if (fields$[name$ as DollarKey].code$ !== id$) continue
                    fieldName$ = name$
                    break
                }
            }
            (this as AnyStringRecord)[fieldName$] = json[jsonKey]
        }
    }

    toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        assertMdJsonModeAvailable$(mode)
        const tsMode$ = (__IS_DEV__ && isMdTsSourceMode$(mode))
        if (tsMode$) requireMdTsSourceContext$(context$)
        if (isRef$(this)) {
            const target$ = refTarget$(this) as md_root
            const storage$ = (target$ as any)[STORE_PATH] as AnyStringRecord
            const predefinedName$ = storage$.predefined_name$ ??
                Object.entries(target$.metadata_$.values_$ ?? {}).find(([, value$]) => value$ === this)?.[0]
            if (tsMode$ && predefinedName$) {
                return `${context$!.metadataClassSourceName$(target$.metadata_$ as unknown as Md_root)}.${predefinedName$}`
            }
            if (tsMode$) throw new Error(`Persistent Ref has no predefined name: ${(this as any).ref_guid_$}`)
            return (this as any).ref_guid_$ || null
        }
        const storage$ = (this as unknown as md_root & { readonly [STORE_PATH]: AnyStringRecord })[STORE_PATH]
        const values$: string[] = []
        const json$: AnyStringRecord = {}
        for (const key$ in storage$) {
            const field$ = this.metadata_$.fields_$?.[key$ as DollarKey]
            const serialized$ = field$
                ? field$.valueToJSON$(storage$[key$], mode, context$)
                : this instanceof md_persistent && key$ in {ref$: 1}
                    ? (storage$[key$] as md_root).toJSON(mode, context$)
                    : this instanceof md_persistent && key$ in {version$: 1}
                        ? storage$[key$]
                    : undefined
            if (field$ && this instanceof md_persistent && !fieldAppliesToObject$(field$, this.metadata_$, objectIsFolder$(this))) {
                // Omit a lazily read default. A populated unavailable field must reach write validation.
                if (mode !== "0" || !serialized$ || typeof serialized$ === "object" && !Object.keys(serialized$).length) continue
            }
            if (serialized$ === undefined || serialized$ === null && !(field$ instanceof attr_scalar_ref_union &&
                this instanceof md_memory_object && (this.metadata_$ as typeof md_memory_object).single_field$)) continue
            if (tsMode$) {
                values$.push(`${key$}: ${serialized$}`)
            } else {
                let jsonKey$: string = key$
                if (mode === "0") {
                    const standardId$ = standardAttributeIds[key$ as keyof typeof standardAttributeIds] as number | undefined
                    const id$ = field$ ? metadataFieldId$(field$) : standardId$
                    if (!id$) throw new Error(`Field ${key$} has no JSON id`)
                    jsonKey$ = String(id$)
                }
                json$[jsonKey$] = serialized$
            }
        }
        return tsMode$ ? `{${values$.join(", ")}}` : json$
    }

    static toJSON(mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        assertMdJsonModeAvailable$(mode)
        const tsMode$ = (__IS_DEV__ && isMdTsSourceMode$(mode))
        if (tsMode$) requireMdTsSourceContext$(context$)
        const demoMode$ = __IS_DEV__ && mode === "TS_demo"
        const storage$ = (this as Md_root & { readonly [STORE_PATH]?: AnyStringRecord })[STORE_PATH] ?? {}
        const values$: string[] = []
        const json$: AnyStringRecord = {}
        for (const key$ in storage$) {
            if (demoMode$ && key$ in {sites$: 1, code$: 1, description$: 1, name$: 1}) continue
            const field$ = this.static_fields_$?.[key$ as DollarKey]
            if (!field$) continue
            const serialized$ = field$.valueToJSON$(storage$[key$], mode, context$)
            if (serialized$ === undefined || serialized$ === null) continue
            if (tsMode$) {
                values$.push(`${key$}: ${serialized$}`)
            } else {
                let jsonKey$: string = key$
                if (mode === "0") {
                    const id$ = metadataFieldId$(field$)
                    if (!id$) throw new Error(`Static field ${key$} has no JSON id`)
                    jsonKey$ = String(id$)
                }
                json$[jsonKey$] = serialized$
            }
        }
        return tsMode$ ? `{${values$.join(", ")}}` : json$
    }

    static toString() {
        const presentation = this.description$ || ("<" + (this.name$ || this.name) + ">")
        if (__IS_DEV__) {
            const owner = (this as Md_root & {
                readonly [STORE_PATH]?: { conf_owner_$?: Md_root }
            })[STORE_PATH]?.conf_owner_$
            if (owner) return `${presentation} (${owner})`
        }
        return presentation
    }

    static format_value_$(value$: unknown): string {
        return value$ == null ? "" : String(value$)
    }

    /** CSS boundary; metadata settings remain typed enum values. */
    static horizontal_align_value_$(value$: unknown): "left" | "center" | "right" {
        return "left"
    }

    /** Committed types cache by context; mutable configurator types compute from their current metadata. */
    static type_default_width_$<Result$>(key$: string, calculate$: () => Result$): Result$ {
        const runtime$ = this[STORE_PATH].type_default_width_runtime_$
        if (!runtime$) throw new Error(`Type width runtime is not initialized: ${this.name}`)
        if (__IS_DEV__ && this[STORE_PATH][STR_conf_mode_$]) return calculate$()
        if (runtime$.cache$.has(key$)) return runtime$.cache$.get(key$) as Result$
        const result$ = calculate$()
        runtime$.cache$.set(key$, result$)
        return result$
    }

    static invalidate_type_default_width_$(): void {
        const runtime$ = this[STORE_PATH]?.type_default_width_runtime_$
        runtime$?.cache$.clear()
    }

    static full_name$(): string {
        const path = this.parent_$?.full_name$();
        return (path ? (path + "/") : "") + this
    }

    static parent$() {
        return this.parent_$
    }

    declare static readonly adjust_value$: (json?: any) => any

    declare static readonly empty_value$: () => any


    declare static readonly code$: number
    declare static readonly name$: string
    declare static readonly description$: string
    declare static readonly icon$: unknown

    static get templates_$(): Readonly<Record<DollarKey, Md_template>> {
        return Object.fromEntries(Object.values(this.children ?? {}).filter((child): child is Md_template => child.prototype instanceof md_template).map(child => [child.name$.split('$').filter(Boolean).at(-1) + '$', child]))
    }
    declare static readonly children: Record<DollarKey, Md_root>

    static spec_$: any = {
        staticFieldValues$: () => ({code$: -1, description$: "Metadata Type"} as const satisfies SpecStatic<Md_root>),
        // instance$: () => ({rerender$} as const satisfies SpecFixedFields<Md_root>),
        // static$: () => ({rerender$} as const satisfies SpecStatic<Md_root>),
        staticFields$: () => ({code$: {role: attr_scalar, type: sys_integer}, name$: {role: attr_scalar, type: sys_pg_name}, description$: {role: attr_scalar, type: sys_string100}, icon$: {role: attr_unknown, type: null}} as const satisfies SpecStaticFields<Md_root>),
    } as const satisfies MdModelClassSpec<Md_root>
}
export const registeredSysTypes: Md_root[] =[]
export const registerType = (Class: Md_root, spec: any): any => {
    registeredSysTypes.push(Class)
    return spec;
};


export type Md_object = typeof md_object
export class md_object extends md_root {
    declare static readonly navigation_text$: string
    /** Lower values appear first within a menu. Ties retain registration order. */
    declare static readonly navigation_order_$?: number
    declare static readonly default_hidden_list_fields_$?: () => readonly attr_field[]
    declare readonly [STORE_PATH]: Partial<this>
    declare static readonly render$: typeof AbstractMoJSX
    declare static readonly to_string$: ((value$: md_object) => string) | undefined
    static readonly adjust_value$ = mdNewInstance

    toString(): string {
        const to_string$ = (this.metadata_$ as unknown as Md_object).to_string$
        return typeof to_string$ === "function" ? to_string$(this) : "<value>"
    }

    copy_object_$(): this {
        const source$ = isRef$(this) ? refTarget$(this) : this
        const json$ = source$.toJSON() as AnyStringRecord
        const frozenValues$: AnyStringRecord = {}
        const sourceStorage$ = source$[STORE_PATH] as AnyStringRecord
        for (const key$ in json$) {
            if (source$.metadata_$.fields_$[key$ as DollarKey]?.frozen$ !== true) continue
            frozenValues$[key$] = copyRefOwnedValue$(sourceStorage$[key$])
            delete json$[key$]
        }
        const resolutionRoot$ = (sourceStorage$ as AnyStringRecord).type_resolution_root$ as Md_root | undefined
        const copy$ = (source$.metadata_$.adjust_value$ as (json?: any, resolutionRoot$?: Md_root) => this)(json$, resolutionRoot$)
        Object.assign(copy$[STORE_PATH], frozenValues$)
        return copy$
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFields$: () => ({navigation_text$: {role: attr_scalar, type: sys_string1000, ...(__IS_DEV__ ? {description$: "Navigation text"} : {})}} as const satisfies SpecStaticFields<Md_object>),
        static$: () => ({to_string$: undefined} as const satisfies SpecStatic<Md_object>),
        staticFieldValues$: () => ({code$: 0, description$: "Object", icon$: __IS_DEV__ ? memory : undefined} as const satisfies SpecStatic<Md_object>),
    } as const satisfies MdModelClassSpec<Md_object>)
}

export type Md_object_with_empty = typeof md_object_with_empty
export class md_object_with_empty extends md_object {
    declare static readonly empty_value_$: md_object_with_empty

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -3, description$: "Object With Empty Value"} as const satisfies SpecStatic<Md_object_with_empty>),
    } as const satisfies MdModelClassSpec<Md_object_with_empty>)
}


export type Md_metadata = typeof md_metadata

export class md_metadata extends md_object {
    declare static readonly [STORE_PATH]: Record<string, unknown> & {configuration_runtime_$: ConfigurationRuntimeState$}
    /** Legacy source attribute. Publication takes its schema from the registered application session. */
    declare static readonly schema_name$: string
    declare static readonly configuration_update_message$: string
    declare static readonly on_configuration_updated_dynamically$?: (event$: ConfigurationUpdatedEvent$) => void | Promise<void>
    /** Default report form used when md_report.main_object_form$ is unset (SKB-09). */
    declare static readonly default_report_form$?: Md_form
    /** Default report settings form used when md_report.main_settings_form$ is unset (SKB-09). */
    declare static readonly default_report_settings_form$?: Md_form
    /** Default report variant form used when md_report.main_variant_form$ is unset (SKB-09). */
    declare static readonly default_report_variant_form$?: Md_form
    /** Configuration-level DataCompositionUserSettings storage override ("browser" | "server" | custom adapter/factory). */
    declare static readonly reports_user_settings_storage$?: unknown
    /** Configuration-level ReportsVariantsStorage override (custom adapter/factory). */
    declare static readonly reports_variants_storage$?: unknown

    static initialize_configuration_runtime_$() {
        // Called in materialization phase 1, before the metadata storage is frozen.
        if (this[STORE_PATH].configuration_runtime_$) throw new Error("Configuration runtime storage is already initialized")
        this[STORE_PATH].configuration_runtime_$ = {listeners_$: new Set(), observed_versions_$: new Set()}
    }

    static subscribe_configuration_updated_dynamically_$(listener$: (event$: ConfigurationUpdatedEvent$) => void | Promise<void>) {
        const listeners$ = this[STORE_PATH].configuration_runtime_$.listeners_$
        listeners$.add(listener$)
        return () => { listeners$.delete(listener$) }
    }

    static initialize_configuration_version_$(value$: unknown, request_$ = browserRuntimeRequest$) {
        const version$ = readConfigurationVersion$(value$)
        const storage$ = this[STORE_PATH].configuration_runtime_$
        if (storage$.request_context_$) throw new Error("Application publication was already initialized")
        if (!version$) return
        storage$.request_context_$ = Object.freeze({
            configuration_version$: version$,
            observe_configuration_version$: (next$: ConfigurationVersion$) => this.observe_configuration_version_$(next$),
            request_$,
        })
    }

    static configuration_request_context_$(): ConfigurationRequestContext$ | undefined {
        return this[STORE_PATH].configuration_runtime_$.request_context_$
    }

    static observe_configuration_version_$(version$: ConfigurationVersion$) {
        const initial$ = this.configuration_request_context_$()?.configuration_version$
        if (!initial$?.enforced || sameConfigurationVersion$(initial$, version$) && version$.ready && version$.enforced) return
        const storage$ = this[STORE_PATH].configuration_runtime_$
        const observed$ = storage$.observed_versions_$
        const key$ = version$.pg_version + "/" + version$.deploy_version + "/" + version$.ready
        if (observed$.has(key$)) return
        observed$.add(key$)
        const event$: ConfigurationUpdatedEvent$ = {configuration$: this, frontend_version$: initial$, backend_version$: version$, refresh$: () => window.location.reload()}
        for (const listener$ of storage$.listeners_$) {
            void Promise.resolve().then(() => listener$(event$)).catch(error$ => console.error("Configuration update notification failed", error$))
        }
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2, description$: "Configuration", icon$: __IS_DEV__ ? viewGridOutline : undefined, configuration_update_message$: "The application configuration has been updated. Refresh the page now?"} as const satisfies SpecStatic<Md_metadata>),
        staticFields$: () => ({
            schema_name$: {role: attr_scalar, type: sys_pg_name},
            configuration_update_message$: {role: attr_scalar, type: sys_string},
            on_configuration_updated_dynamically$: {role: attr_event, type: null},
            default_report_form$: {role: attr_type, type: md_form, frozen$: true},
            default_report_settings_form$: {role: attr_type, type: md_form, frozen$: true},
            default_report_variant_form$: {role: attr_type, type: md_form, frozen$: true},
            reports_user_settings_storage$: {role: attr_unknown, type: null},
            reports_variants_storage$: {role: attr_unknown, type: null},
        } as const satisfies SpecStaticFields<Md_metadata>),
    } as const satisfies MdModelClassSpec<Md_metadata>)
}

export type Md_scalars = typeof md_scalars
export function isSharedScalar$(type$: Md_root | null | undefined): type$ is Md_scalars & {readonly shared_domain_$: true} {
    return !!type$ && Object.getPrototypeOf(type$) === md_scalars &&
        (type$ as Md_root & {readonly shared_domain_$?: true}).shared_domain_$ === true
}
export class md_scalars extends md_root {
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly horizontal_align$: sys_horizontal_align

    static horizontal_align_value_$(value$: unknown): "left" | "center" | "right" {
        const align$ = this.horizontal_align$
        if (align$ === sys_horizontal_align.left$) return "left"
        if (align$ === sys_horizontal_align.center$) return "center"
        if (align$ === sys_horizontal_align.right$) return "right"
        return this === md_number || this.prototype instanceof md_number ||
            this === md_temporal || this.prototype instanceof md_temporal ||
            this === md_boolean || this.prototype instanceof md_boolean ? "right" : "left"
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -4, description$: "Scalar", icon$: __IS_DEV__ ? flaskOutline : undefined} as const satisfies SpecStatic<Md_scalars>),
        staticFields$: () => ({sites$: {role: attr_ref_list, type: md_site}, horizontal_align$: {role: attr_memory, type: sys_horizontal_align, description$: "Horizontal align"}} as const satisfies SpecStaticFields<Md_scalars>),
    } as const satisfies MdModelClassSpec<Md_scalars>)
}

// Retired system type codes -2110 and -2111 are reserved and must never be reused.

export type Md_union = typeof md_union
export class md_union extends md_root {
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static types$: (Md_boolean | Md_number | Md_string | Md_temporal | Md_persistent | Md_memory_object)
    declare static readonly types_$: readonly Md_root[]
    declare static readonly types_refs_$: readonly Md_persistent[]
    declare static readonly type_boolean_$: Md_boolean | undefined
    declare static readonly type_memory_object_$: readonly Md_memory_object[]
    declare static readonly type_number_$: Md_number | undefined
    declare static readonly type_string_$: Md_string | undefined
    declare static readonly type_temporal_$: Md_temporal | undefined
    declare static readonly main_object_form$: Md_form
    declare static readonly main_list_form$: Md_form
    declare static readonly main_choice_form$: Md_form
    static readonly adjust_value$ = mdNewUnion
    static readonly format_value_$ = mdFormatUnion$
    static readonly horizontal_align_value_$ = mdAlignUnion$
    static readonly attribute_form_$: "union" = "union"
    static readonly empty_value_$ = null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        types$: () => ([md_boolean, md_number, md_string, md_temporal, md_catalog, md_document, md_enum, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts, md_memory_object] as const satisfies SpecTypes<Md_union>),
        staticFieldValues$: () => ({code$: -5, description$: "Union", icon$: __IS_DEV__ ? vectorUnion : undefined} as const satisfies SpecStatic<Md_union>),
        staticFields$: () => ({
            sites$: {role: attr_ref_list, type: md_site},
            main_object_form$: {role: attr_type, type: md_form, frozen$: true},
            main_list_form$: {role: attr_type, type: md_form, frozen$: true},
            main_choice_form$: {role: attr_type, type: md_form, frozen$: true},
        } as const satisfies SpecStaticFields<Md_union>),
    } as const satisfies MdModelClassSpec<Md_union>)
}


export type Md_subsystem = typeof md_subsystem
export class md_subsystem extends md_object_with_empty {
    declare navigation_text$: string
    declare picture$: string
    declare predefined_name$: string
    declare description$: string
    declare parent$: md_subsystem

    fullName$(): string {
        const parent$ = this.parent$
        const name$ = String(this)
        return parent$ === parent$.metadata_$.empty_value_$ ? name$ : `${parent$.fullName$()}/${name$}`
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        static$: () => ({to_string$: subsystemRepresentation$} as const satisfies SpecStatic<Md_subsystem>),
        staticFieldValues$: () => ({code$: -7, description$: "Subsystem", icon$: fileTree} as const satisfies SpecStatic<Md_subsystem>),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            description$: {role: attr_scalar, type: sys_string100},
            navigation_text$: {role: attr_scalar, type: sys_string1000, ...(__IS_DEV__ ? {description$: "Navigation text"} : {})},
            picture$: {role: attr_scalar, type: sys_string100, ...(__IS_DEV__ ? {description$: "Icon"} : {})},
            parent$: {role: attr_standard, type: md_subsystem}
        } as const satisfies SpecFields<Md_subsystem>),
    } as const satisfies MdModelClassSpec<Md_subsystem>)
}

export type Md_boolean = typeof md_boolean
export class md_boolean extends md_scalars {
    declare private readonly md_boolean_brand_$: void
    declare static readonly mode$: sys_boolean_mode
    declare static readonly true_text$: string
    declare static readonly false_text$: string
    static readonly adjust_value$ = mdNewBoolean
    static readonly empty_value_$ = false
    static format_value_$(value$: unknown): string {
        return value$ == null ? "" : value$ ? this.true_text$ || "Yes" : this.false_text$ || "No"
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFields$: () => ({
            mode$: {role: attr_memory, type: sys_boolean_mode},
            true_text$: {role: attr_scalar, type: sys_string},
            false_text$: {role: attr_scalar, type: sys_string},
        } as const satisfies SpecStaticFields<Md_boolean>),
        staticFieldValues$: () => ({code$: -8, description$: "Boolean", icon$: __IS_DEV__ ? toggleSwitchOutline : undefined} as const satisfies SpecStatic<Md_boolean>),
    } as const satisfies MdModelClassSpec<Md_boolean>)
}

export type Md_number = typeof md_number
export class md_number extends md_scalars {
    declare private readonly md_number_brand_$: void
    declare static readonly format$: string
    declare static readonly edit_format$: string
    declare static readonly digit_count$: number
    declare static readonly precision$: number
    declare static readonly mode$: sys_number_mode
    declare static readonly min_value$: number | null | undefined
    declare static readonly max_value$: number | null | undefined
    static readonly adjust_value$ = mdNewNumber
    static readonly empty_value_$ = 0

    static format_value_$(value$: unknown): string {
        return value$ == null ? "" : formatNumber$(Number(value$), this.digit_count$ ? this.precision$ : 0, parseNumberFormat$(this.format$))
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -9, description$: "Number", icon$: __IS_DEV__ ? numeric : undefined} as const satisfies SpecStatic<Md_number>),
        staticFields$: () => ({
            digit_count$: {role: attr_scalar, type: sys_integer},
            format$: {role: attr_scalar, type: sys_string},
            edit_format$: {role: attr_scalar, type: sys_string},
            precision$: {role: attr_scalar, type: sys_integer},
            mode$: {role: attr_memory, type: sys_number_mode},
            min_value$: {role: attr_scalar_ref_union, type: sys_integer_null},
            max_value$: {role: attr_scalar_ref_union, type: sys_integer_null},
        } as const satisfies SpecStaticFields<Md_number>),
    } as const satisfies MdModelClassSpec<Md_number>)
}

export type Md_string = typeof md_string
export class md_string extends md_scalars {
    declare private readonly md_string_brand_$: void
    declare static readonly length$: number
    declare static readonly fixed_char$: string
    declare static readonly multi_line$: boolean
    declare static readonly mode$: sys_string_mode
    static readonly adjust_value$ = mdNewString
    static readonly empty_value_$: string = ""
    declare static readonly regexp$: string
    declare static readonly mask$: string


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -10, description$: "String", icon$: __IS_DEV__ ? alphabetical : undefined, multi_line$: false} as const satisfies SpecStatic<Md_string>),
        staticFields$: () => ({
            length$: {role: attr_scalar, type: sys_integer},
            fixed_char$: {role: attr_scalar, type: sys_string},
            mode$: {role: attr_memory, type: sys_string_mode},
            regexp$: {role: attr_scalar, type: sys_string},
            multi_line$: {role: attr_scalar, type: sys_bool, code$: 0},
            mask$: {role: attr_scalar, type: sys_string},
        } as const satisfies SpecStaticFields<Md_string>),
    } as const satisfies MdModelClassSpec<Md_string>)
}

export type Md_temporal = typeof md_temporal
export class md_temporal extends md_scalars {
    declare private readonly md_temporal_brand_$: void
    declare static readonly mode$: sys_temporal_kind
    declare static readonly format$: sys_temporal_format | undefined
    declare static readonly edit_format$: sys_temporal_format | undefined
    static readonly adjust_value$ = mdNewTemporal
    // Cyclic imports can define this class before the temporal cache is initialized.
    static #emptyDate?: Readonly<T>
    static get empty_value_$(): Readonly<T> {
        return md_temporal.#emptyDate ??= freeze(mdNewTemporal.call(md_temporal))
    }
    static format_value_$(value$: unknown): string {
        if (value$ == null) return ""
        if (!(value$ instanceof Date)) throw new Error("Expected a temporal value")
        return formatTemporal$(value$, this)
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -11, description$: "Temporal", icon$: __IS_DEV__ ? clockTimeFourOutline : undefined} as const satisfies SpecStatic<Md_temporal>),
        staticFields$: () => ({mode$: {role: attr_memory, type: sys_temporal_kind}, format$: {role: attr_memory, type: sys_temporal_format}, edit_format$: {role: attr_memory, type: sys_temporal_format}} as const satisfies SpecStaticFields<Md_temporal>),
    } as const satisfies MdModelClassSpec<Md_temporal>)
}

export type Md_blob = typeof md_blob
export class md_blob extends md_scalars {
    declare private readonly md_blob_brand_$: void
    declare static readonly max_length$: number
    declare static readonly mode$: sys_blob_mode
    declare static readonly mime$: Ref<sys_mime_type>
    /** Comma-separated dot-prefixed file extensions used by data-mode file fields, for example ".pdf,.docx". */
    declare static readonly extensions$: string
    declare static readonly image_processing$: sys_blob_image_processing
    declare static readonly image_source$: Md_blob | undefined
    declare static readonly image_max_dimension$: number
    declare static readonly image_max_pixels$: number
    static readonly adjust_value$ = mdNewBlob
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -12, description$: "Blob", icon$: __IS_DEV__ ? codeJson : undefined} as const satisfies SpecStatic<Md_blob>),
        staticFields$: () => ({max_length$: {role: attr_scalar, type: sys_integer}, mode$: {role: attr_memory, type: sys_blob_mode}, mime$: {role: attr_ref, type: sys_mime_type}, extensions$: {role: attr_scalar, type: sys_string}, image_processing$: {role: attr_memory, type: sys_blob_image_processing}, image_source$: {role: attr_type, type: md_scalars}, image_max_dimension$: {role: attr_scalar, type: sys_integer}, image_max_pixels$: {role: attr_scalar, type: sys_integer}} as const satisfies SpecStaticFields<Md_blob>),
    } as const satisfies MdModelClassSpec<Md_blob>)
}

/** A named set of CSS declarations shared by a configuration's lists. */
export type Md_style = typeof md_style
export class md_style extends md_object_with_empty {
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly class_name$: string
    declare static readonly css_text$: string
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2570, description$: "Style", icon$: __IS_DEV__ ? paletteOutline : undefined}),
        staticFields$: () => ({sites$: {role: attr_ref_list, type: md_site}, class_name$: {role: attr_scalar, type: sys_string}, css_text$: {role: attr_scalar, type: sys_string, description$: "CSS declarations"}}),
    } as const satisfies MdModelClassSpec<Md_style>)
}

export type Md_template = typeof md_template
export class md_template extends md_object_with_empty {
    declare static readonly read_type$: typeof md_persistent | null
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly template_kind$: sys_template_kind
    static source$(): unknown { return {schema_version:1,kind:"template",title:this.description$,sections:{Body:{col_widths_mm:[100],rows:[{cells:[{c:1,text:this.description$}]}]}}} }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -80, description$: "Print template", icon$: __IS_DEV__ ? fileTableOutline : undefined, template_kind$: sys_template_kind.spreadsheet$}),
        staticFields$: () => ({sites$: {role: attr_ref_list, type: md_site}, read_type$: {role: attr_type, type: md_persistent}, template_kind$: {role: attr_memory, type: sys_template_kind}})
    } as const satisfies MdModelClassSpec<Md_template>)
}

export type Md_report = typeof md_report
/** First-class addressable SKD report owner. */
export class md_report extends md_object {
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly sub_system$: md_subsystem
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly route_path$: string
    declare static readonly main_object_form$?: Md_form
    declare static readonly main_settings_form$?: Md_form
    declare static readonly main_variant_form$?: Md_form
    /** Report-level DataCompositionUserSettings storage override ("browser" | "server" | custom adapter/factory). */
    declare static readonly user_settings_storage$?: unknown
    /** Report-level ReportsVariantsStorage override (custom adapter/factory). */
    declare static readonly variants_storage$?: unknown
    /** Optional server-side OnComposeResult SQL procedure name (invoked with StandardProcessing flag). */
    declare static readonly on_compose_result$?: string
    declare static readonly schema_json$?: () => unknown
    declare static readonly schema$?: q_schema

    /** Default report schema accessor; subclasses override schema_json$() to supply canonical JSON. */
    static build_schema$(): unknown {
        return this.schema_json$?.()
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({
            code$: -83,
            description$: __IS_DEV__ ? "Report" : "",
            route_path$: "-",
        } as const satisfies SpecStatic<Md_report>),
        staticFields$: () => {
            const schemaType$ = registeredSysTypes.find(type$ =>
                typeof type$.spec_$?.staticFieldValues$ === "function" && type$.spec_$.staticFieldValues$()?.code$ === -1323
            ) as Q_schema | undefined
            return {
                sites$: {role: attr_ref_list, type: md_site},
                sub_system$: {role: attr_memory, type: md_subsystem},
                include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
                route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
                main_object_form$: {role: attr_type, type: md_form, frozen$: true},
                main_settings_form$: {role: attr_type, type: md_form, frozen$: true},
                main_variant_form$: {role: attr_type, type: md_form, frozen$: true},
                user_settings_storage$: {role: attr_unknown, type: null},
                variants_storage$: {role: attr_unknown, type: null},
                on_compose_result$: {role: attr_scalar, type: sys_pg_name, description$: "OnComposeResult Hook"},
                ...(schemaType$ ? {schema$: {role: attr_memory, type: schemaType$}} : {}),
            }
        },
    } as const satisfies MdModelClassSpec<Md_report>)
}

export type Md_form = typeof md_form
export class md_form extends md_object {
    declare static readonly owner$?: Md_root
    declare static readonly route_path$: string
    declare parameters$: Sys_ui_form_parameters
    declare static jsx_$: (props: md_form["parameters$"]) => JSX.Element
    declare static open_$: (parameters?: md_form["parameters$"]) => Promise<unknown>
    declare static readonly form$: FormFieldRuntime
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly main_form_sites$: attr_list_wrapper<typeof md_site>
    static readonly main_form_roles_$ = {
        main_home_form$: "main_home_form$", main_object_form$: "main_object_form$",
        main_list_form$: "main_list_form$", main_choice_form$: "main_choice_form$",
        main_folder_form$: "main_folder_form$", main_folder_choice_form$: "main_folder_choice_form$",
        main_settings_form$: "main_settings_form$", main_variant_form$: "main_variant_form$",
    } as const
    static readonly default_report_form_roles_$ = {
        default_report_form$: "default_report_form$",
        default_report_settings_form$: "default_report_settings_form$",
        default_report_variant_form$: "default_report_variant_form$",
    } as const
    static isOwnerFormRole_$(key$: string) {
        return key$ in this.main_form_roles_$ && !(key$ in {main_home_form$: 1})
    }
    declare static readonly main_home_form$: boolean
    declare static readonly main_object_form$: boolean
    declare static readonly main_list_form$: boolean
    declare static readonly main_choice_form$: boolean
    declare static readonly main_folder_form$: boolean
    declare static readonly main_folder_choice_form$: boolean
    declare static readonly main_settings_form$: boolean
    declare static readonly main_variant_form$: boolean
    declare static readonly default_report_form$: boolean
    declare static readonly default_report_settings_form$: boolean
    declare static readonly default_report_variant_form$: boolean
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -13, description$: "Form", icon$: formSelect} as const satisfies SpecStatic<Md_form>),
        commands$: () => ({}),
        staticFields$: () => ({
            form$: {role: attr_unknown, type: null},
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            sites$: {role: attr_ref_list, type: md_site},
            main_form_sites$: {role: attr_ref_list, type: md_site, description$: "Default form for sites"},
            main_home_form$: {role: attr_scalar, type: sys_bool_null},
            main_object_form$: {role: attr_scalar, type: sys_bool_null},
            main_list_form$: {role: attr_scalar, type: sys_bool_null},
            main_folder_form$: {role: attr_scalar, type: sys_bool_null},
            main_folder_choice_form$: {role: attr_scalar, type: sys_bool_null},
            main_choice_form$: {role: attr_scalar, type: sys_bool_null},
            main_settings_form$: {role: attr_scalar, type: sys_bool_null},
            main_variant_form$: {role: attr_scalar, type: sys_bool_null},
            default_report_form$: {role: attr_scalar, type: sys_bool_null},
            default_report_settings_form$: {role: attr_scalar, type: sys_bool_null},
            default_report_variant_form$: {role: attr_scalar, type: sys_bool_null},
        } as const satisfies SpecStaticFields<Md_form>),
    } as const satisfies MdModelClassSpec<Md_form>)
}

export type CommandContext$ = {
    readonly form$: import("src/platform/ui/form/runtime-form").RuntimeForm<any>
    readonly application$: import("src/platform/runtime/application-context").ApplicationContext$ | undefined
}

/** Covariant read view of a materialized metadata type list. The configurator owns mutations. */
export type CommandTypes$<Type$ extends Md_persistent> = Iterable<{readonly value$: Type$}> & {
    readonly firstRow: {readonly value$: Type$} | undefined
}
type CommandSignature$ = Pick<Md_command, "parameter_types$" | "parameter_usage_mode$">
type ParameterType$<Command$ extends CommandSignature$> = NonNullable<Command$["parameter_types$"]["firstRow"]>["value$"]
type ParameterRef$<Type$ extends Md_persistent> = Type$ extends Md_persistent ? Ref<InstanceType<Type$>> : never
type CommandRef$<Command$ extends CommandSignature$> = ParameterRef$<ParameterType$<Command$>>
export type CommandParameter$<Command$ extends CommandSignature$> =
    Command$["parameter_usage_mode$"] extends typeof sys_command_parameter_usage_mode.multi_row$ ? readonly CommandRef$<Command$>[] :
    Command$["parameter_usage_mode$"] extends typeof sys_command_parameter_usage_mode.single_row$ ? CommandRef$<Command$> :
    Command$["parameter_usage_mode$"] extends typeof sys_command_parameter_usage_mode.independent$ ? void :
    Md_persistent extends ParameterType$<Command$> ? void : CommandRef$<Command$>
export type CommandHandler$<Command$ extends CommandSignature$> = (parameter$: CommandParameter$<Command$>, context$: CommandContext$) => void | Promise<void>

export type Md_command = typeof md_command
export class md_command extends md_object {
    declare static readonly comment$: string
    declare static readonly group$: md_command_group
    declare static readonly modifies_data$: boolean
    declare static readonly picture$: string
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly sub_system$: md_subsystem
    declare static readonly parameter_types$: CommandTypes$<Md_persistent>
    declare static readonly creation_target$: Md_persistent | null
    declare static readonly list_target$: Md_object | null
    declare static readonly filter_field_id$: number
    declare static readonly custom_trigger$: md_trigger
    declare static readonly trigger_field_id$: number
    declare static readonly visible_for$?: (context$: CommandContext$) => boolean
    declare static readonly title_for$?: (context$: CommandContext$) => string
    declare static readonly execute$?: (parameter$: never, context$: CommandContext$) => void | Promise<void>

    declare static readonly representation$: string
    declare static readonly button_representation$: sys_command_button_representation
    declare static readonly tooltip$: string
    declare static readonly parameter_usage_mode$: sys_command_parameter_usage_mode
    declare static readonly shortcut$: string


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -14, description$: "Command", icon$: playCircleOutline} as const satisfies SpecStatic<Md_command>),
        staticFields$: () => ({
            group$: {role: attr_memory, type: md_command_group, description$: "Group"},
            picture$: {role: attr_scalar, type: sys_string, description$: "Icon"},
            sites$: {role: attr_ref_list, type: md_site, description$: "Sites"},
            sub_system$: {role: attr_memory, type: md_subsystem, description$: "Subsystem"},
            parameter_types$: {role: attr_type_list, type: md_persistent, description$: "Parameter types"},
            creation_target$: {role: attr_type, type: md_persistent, description$: "Create based on target"},
            list_target$: {role: attr_type, type: md_object, description$: "Open list"},
            filter_field_id$: {role: attr_scalar, type: sys_integer, description$: "List filter field ID"},
            custom_trigger$: {role: attr_memory, type: md_trigger, description$: "Custom trigger"},
            trigger_field_id$: {role: attr_scalar, type: sys_integer, description$: "Trigger input field ID"},
            comment$: {role: attr_scalar, type: sys_string1000, description$: "Comment"},
            modifies_data$: {role: attr_scalar, type: sys_bool, description$: "Modifies data"},
            representation$: {role: attr_scalar, type: sys_string100, description$: "Caption"},
            button_representation$: {role: attr_memory, type: sys_command_button_representation, description$: "Button display"},
            tooltip$: {role: attr_scalar, type: sys_string1000, description$: "Tooltip"},
            parameter_usage_mode$: {role: attr_memory, type: sys_command_parameter_usage_mode, description$: "Parameter usage mode"},
            shortcut$: {role: attr_scalar, type: sys_string100, description$: "Shortcut"}
        } as const satisfies SpecStaticFields<Md_command>),
    } as const satisfies MdModelClassSpec<Md_command>)
}

export type PersistentWriteState$ = {
    pending_write$?: {request$: Promise<Sys_ui_operation_result>, mode$?: sys_document_write_mode}
    creation_key$?: string
}

export type PersistentWriteOptions$ = {
    readonly document_write_mode$?: sys_document_write_mode
    readonly params$?: unknown
    readonly characteristics$?: PersistentCharacteristicWrite$
}

export type Md_persistent = typeof md_persistent
export class md_persistent extends md_object_with_empty {
    /** A projected site contract can carry this identity without exposing the table. */
    declare static readonly reference_only_$?: true
    #capabilities$?: import("src/platform/runtime/live-capabilities").ObjectCapabilities$
    get object_capabilities_$() { return this.#capabilities$ }
    set object_capabilities_$(value$: import("src/platform/runtime/live-capabilities").ObjectCapabilities$ | undefined) { this.#capabilities$ = value$ }
    // Private slots remain writable after md_root freezes the public object shell.
    // They are never descriptor storage, business fields, or canonical-copy payload.
    #write_state_$?: PersistentWriteState$
    #write_operation_$?: md_persistent["write_$"]

    static writePending_$(value$: md_persistent) {
        return value$.#write_state_$?.pending_write$ !== undefined
    }

    static writeOperation_$(value$: md_persistent) {
        if (isRef$(value$) || isReadonlyPersistentReceiver$(value$)) return undefined
        return value$.#write_operation_$ ??= persistentObjectWrite$.bind(value$, value$.#write_state_$ ??= {})
    }
    declare private readonly md_persistent_brand_$: void
    declare static readonly presentation_template$: PresentationTemplate$ | null
    declare static readonly route_path$: string
    declare static readonly list_row_height$: number
    /** Initial grouping for the automatic list. Choice forms keep their own presentation. */
    declare static readonly default_list_group_fields_$?: () => readonly attr_field[]
    declare static readonly default_list_tree_level_$?: () => -1 | 0 | 1
    declare static readonly default_list_guide_$?: () => {title$: string, link$?: string}
    /** Opt in to a detached new-record preview over the generated list. */
    declare static readonly default_list_preview_title_$?: () => string
    /** Match word prefixes in ordinary list and reference input searches. */
    declare static readonly word_search_$?: boolean
    declare static readonly choice_empty_hint_$?: string
    declare readonly description$?: string
    declare readonly ref_guid_$: Guid
    declare readonly ref$: this
    declare readonly ref_target_$: md_persistent
    declare readonly version$: number
    declare static readonly instances_$: ReadonlyMap<Guid, Ref<md_persistent>>
    declare static readonly main_object_form$: Md_form
    declare static readonly main_list_form$: Md_form
    declare static readonly main_choice_form$: Md_form
    declare static readonly main_folder_form$: Md_form
    declare static readonly main_folder_choice_form$: Md_form
    declare readonly write_$: (options$?: PersistentWriteOptions$ | PersistentCharacteristicWrite$, source$?: "form") => Promise<Sys_ui_operation_result>
    declare readonly delete_$: () => Promise<Sys_ui_operation_result>

    static getRef$<Class extends Md_persistent>(this: Class, value$?: string | number | Ref<InstanceType<Class>>): Ref<InstanceType<Class>> {
        return getRef$(this, value$)
    }

    override toString(): string {
        if (isRef$(this) && (this instanceof md_catalog || this instanceof md_characteristic_type_plan || this instanceof md_chart_of_accounts) && this.predefined_name$) {
            const configuration$ = metadataTypeRoot$(this.metadata_$) as Md_metadata
            if (configuration$[STORE_PATH].configuration_runtime_$?.predefined_presentations_$?.observe$(this) === false) return ""
        }
        return super.toString()
    }

    static create_new_$<Class extends Md_persistent>(this: Class, folder$ = false): InstanceType<Class> {
        const object$ = this.adjust_value$() as InstanceType<Class>
        if (folder$) {
            if (!folderCatalog$(this)) throw new Error(`Cannot create a folder in ${this.name$}`)
            Reflect.set(object$, this.fields_$.is_group$.name$, true)
        }
        for (const field$ of valuesIncludingInherited(this.fields_$)) {
            if (folderCatalog$(this) && !fieldAppliesToObject$(field$, this, folder$)) continue
            const defaultValue$ = field$.default_value$
            if (defaultValue$ == null) continue
            ;(object$ as unknown as Record<string, unknown>)[field$.name$] = defaultValue$
        }
        if (object$ instanceof md_chart_of_accounts && this.fields_$.account_type$?.default_value$ == null)
            object$.account_type$ = sys_account_type.active_passive$
        const date$ = this.fields_$.date$
        if (date$ instanceof attr_standard && object$ instanceof md_document) {
            const value$: unknown = Reflect.get(object$, date$.name$)
            const empty$ = date$.value_type$?.empty_value_$
            if (value$ == null || value$ instanceof Date && empty$ instanceof Date && value$.getTime() === empty$.getTime()) {
                Reflect.set(object$, date$.name$, documentDay$())
            }
        }
        return object$
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        static$: () => ({to_string$: persistentRepresentation$} as const satisfies SpecStatic<Md_persistent>),
        staticFieldValues$: () => ({code$: -15, description$: "Reference", icon$: databaseOutline} as const satisfies SpecStatic<Md_persistent>),
        staticFields$: () => ({
            presentation_template$: {role: attr_unknown, type: null, description$: "Presentation Template"},
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            list_row_height$: {role: attr_scalar, type: sys_integer, description$: "Default List Row Height (px)"},
            main_object_form$: {role: attr_type, type: md_form, frozen$: true},
            main_list_form$: {role: attr_type, type: md_form, frozen$: true},
            main_folder_form$: {role: attr_type, type: md_form, frozen$: true},
            main_folder_choice_form$: {role: attr_type, type: md_form, frozen$: true},
            main_choice_form$: {role: attr_type, type: md_form, frozen$: true},
        } as const satisfies SpecStaticFields<Md_persistent>),
    } as const satisfies MdModelClassSpec<Md_persistent>)
}

Object.defineProperty(md_persistent.prototype, Reflect.ownKeys({get_object_$: 1})[0], {
    get(this: md_persistent) {
        return isRef$(this) ? persistentReferenceGetObject$ : undefined
    },
})
Object.defineProperty(md_persistent.prototype, Reflect.ownKeys({write_$: 1})[0], {
    get(this: md_persistent) {
        return md_persistent.writeOperation_$(this)
    },
})
Object.defineProperty(md_persistent.prototype, Reflect.ownKeys({version$: 1})[0], {
    get(this: md_persistent) {
        return (this[STORE_PATH] as {version$?: number}).version$ ?? 0
    },
})

Object.defineProperty(md_persistent.prototype, Reflect.ownKeys({delete_$: 1})[0], {
    get(this: md_persistent) {
        return isRef$(this) || isReadonlyPersistentReceiver$(this) ? undefined : persistentObjectDelete$
    },
})

Object.defineProperty(md_persistent.prototype, STR_ref_$, {
    get(this: md_persistent) {
        if (isRef$(this)) return this
        const target$ = this as unknown as md_persistent
        return target$[STORE_PATH].ref$ || target$.metadata_$.empty_value_$
    },
})
Object.defineProperty(md_persistent.prototype, STR_ref_target_$, {
    get(this: md_persistent) {
        return isRef$(this) ? refTarget$(this) : this
    },
})

export type Md_site = typeof md_site
export class md_site extends md_persistent {
    declare predefined_name$: string
    declare description$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        static$: () => ({to_string$: siteRepresentation$} as const satisfies SpecStatic<Md_site>),
        staticFieldValues$: () => ({code$: -6, description$: "Site", icon$: __IS_DEV__ ? web : undefined} as const satisfies SpecStatic<Md_site>),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            description$: {role: attr_scalar, type: sys_string100},
        } as const satisfies SpecFields<Md_site>),
    } as const satisfies MdModelClassSpec<Md_site>)
}

export type ObjectCharacteristicsBinding$ = {
    readonly id$: number
    readonly definition_type$: Md_characteristic_type_plan
    readonly value_register$: Md_independent_info_register
    readonly choices_type$?: Md_catalog
    readonly definition_key$: attr_field
    readonly register_object$: attr_field
    readonly register_property$: attr_field
    readonly register_value$: attr_field
    readonly applicability_$?: {
        readonly object_kind$: attr_field
        readonly membership_kind$: attr_field
        readonly membership_property$: attr_field
        readonly matches$?: readonly {
            readonly object_field$: attr_field
            readonly membership_field$: attr_field
            readonly empty_matches_all$?: boolean
        }[]
    } & (
        | {readonly membership_catalog$: Md_catalog; readonly membership_register$?: never}
        | {readonly membership_register$: Md_independent_info_register; readonly membership_catalog$?: never}
    )
}
export type CatalogCharacteristicsBinding$ = ObjectCharacteristicsBinding$

export type Md_catalog = typeof md_catalog
export class md_catalog extends md_persistent {
    declare private readonly md_catalog_brand_$: void
    declare predefined_name$: string
    declare static readonly object_presentation$: string
    declare static readonly extended_object_presentation$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly auto_numbering$: boolean | null
    declare static readonly check_unique$: boolean | null
    declare static readonly codes_series$: sys_codes_series
    declare static readonly clear_code_on_owner_change$: boolean
    declare static readonly characteristics_binding_$?: () => ObjectCharacteristicsBinding$
    declare static readonly characteristic_columns$: boolean


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -16, description$: "Catalog", icon$: bookOpenOutline} as const satisfies SpecStatic<Md_catalog>),
        staticFields$: () => ({
            object_presentation$: {role: attr_scalar, type: sys_string100},
            extended_object_presentation$: {role: attr_scalar, type: sys_string100},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            sites$: {role: attr_ref_list, type: md_site},
            characteristic_columns$: {role: attr_scalar, type: sys_bool},
            auto_numbering$: {role: attr_scalar, type: sys_bool_null, description$: "Auto numbering"},
            check_unique$: {role: attr_scalar, type: sys_bool_null, description$: "Check unique"},
            codes_series$: {role: attr_memory, type: sys_codes_series},
            clear_code_on_owner_change$: {role: attr_scalar, type: sys_bool}
        } as const satisfies SpecStaticFields<Md_catalog>),
        instanceFields$: () => ({predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar}} as const satisfies SpecFields<Md_catalog>),
    } as const satisfies MdModelClassSpec<Md_catalog>)
}

/** Document dates store the user's local calendar components in UTC. */
export function documentDay$(now$ = new Date()) {
    return new Date(Date.UTC(now$.getFullYear(), now$.getMonth(), now$.getDate()))
}

export type PostingRegister$ = Md_info_register | Md_accumulation_register | Md_turnover_register | Md_accounting_register
export type Md_document = typeof md_document
export class md_document extends md_persistent {
    declare private readonly md_document_brand_$: void
    declare static readonly object_presentation$: string
    declare static readonly extended_object_presentation$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly auto_numbering$: boolean | null
    declare static readonly check_unique$: boolean | null
    declare static readonly codes_periodicity$: sys_codes_periodicity | md_document_numerator
    /** Omitted keeps the accounting defaults. An empty list still enables posting events. */
    declare static readonly posting_registers_$?: () => readonly PostingRegister$[]
    declare static readonly register_records_deletion$?: RegisterRecordsDeletion$
    declare static readonly register_records_writing_on_post$?: RegisterRecordsWritingOnPost$
    declare static readonly characteristics_binding_$?: () => ObjectCharacteristicsBinding$
    declare static readonly characteristic_columns$: boolean

    /** Movements read or written explicitly through this document stay scoped to its reference. */
    accounting_records_$<T extends Md_accounting_register>(register$: T, operation$?: AccountingRecordOperation$): sys_accounting_register_record_set<T> {
        return new sys_accounting_register_record_set(register$, operation$, getRef$(this.metadata_$ as Md_document, this.ref$.ref_guid_$))
    }


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -17, description$: "Document", icon$: fileDocument} as const satisfies SpecStatic<Md_document>),
        staticFields$: () => ({
            object_presentation$: {role: attr_scalar, type: sys_string100},
            extended_object_presentation$: {role: attr_scalar, type: sys_string100},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            sites$: {role: attr_ref_list, type: md_site},
            characteristic_columns$: {role: attr_scalar, type: sys_bool},
            auto_numbering$: {role: attr_scalar, type: sys_bool_null, description$: "Auto numbering"},
            check_unique$: {role: attr_scalar, type: sys_bool_null, description$: "Check unique"},
            codes_periodicity$: {role: attr_memory, type: sys_document_codes_periodicity, description$: "Codes periodicity"},
            register_records_deletion$: {role: attr_scalar, type: sys_string100, description$: "Register records deletion"},
            register_records_writing_on_post$: {role: attr_scalar, type: sys_string100, description$: "Register records writing on post"}
        } as const satisfies SpecStaticFields<Md_document>),
    } as const satisfies MdModelClassSpec<Md_document>)
}

export type Md_enum = typeof md_enum
export class md_enum extends md_persistent {
    declare private readonly md_enum_brand_$: void
    declare predefined_name$: string
    declare description$: string
    declare static readonly sites$: attr_list_wrapper<typeof md_site>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        static$: () => ({to_string$: descriptionRepresentation$} as const satisfies SpecStatic<Md_enum>),
        staticFieldValues$: () => ({code$: -18, description$: "Enumeration", icon$: formatListChecks} as const satisfies SpecStatic<Md_enum>),
        staticFields$: () => ({sites$: {role: attr_ref_list, type: md_site}} as const satisfies SpecStaticFields<Md_enum>),
        instanceFields$: () => ({predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar}, description$: {role: attr_scalar, type: sys_string100}} as const satisfies SpecFields<Md_enum>),
    } as const satisfies MdModelClassSpec<Md_enum>)
}

export type Md_characteristic_type_plan = typeof md_characteristic_type_plan
export class md_characteristic_type_plan extends md_persistent {
    declare private readonly md_characteristic_type_plan_brand_$: void
    declare predefined_name$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly auto_numbering$: boolean | null
    declare static readonly check_unique$: boolean | null
    declare static readonly codes_series$: sys_codes_series


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -19, description$: "Characteristic Type Plan", icon$: fileTree} as const satisfies SpecStatic<Md_characteristic_type_plan>),
        staticFields$: () => ({
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            sites$: {role: attr_ref_list, type: md_site},
            auto_numbering$: {role: attr_scalar, type: sys_bool_null, description$: "Auto numbering"},
            check_unique$: {role: attr_scalar, type: sys_bool_null, description$: "Check unique"},
            codes_series$: {role: attr_memory, type: sys_codes_series}
        } as const satisfies SpecStaticFields<Md_characteristic_type_plan>),
        instanceFields$: () => ({predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar}} as const satisfies SpecFields<Md_characteristic_type_plan>),
    } as const satisfies MdModelClassSpec<Md_characteristic_type_plan>)
}

export type Md_exchange_plan = typeof md_exchange_plan
export class md_exchange_plan extends md_persistent {
    declare private readonly md_exchange_plan_brand_$: void
    declare predefined_name$: string
    declare static readonly object_presentation$: string
    declare static readonly extended_object_presentation$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly exchange_plan_binding_$?: () => ExchangePlanBinding$

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -70, description$: "Exchange plan", icon$: databaseSync} as const satisfies SpecStatic<Md_exchange_plan>),
        staticFields$: () => ({
            object_presentation$: {role: attr_scalar, type: sys_string100},
            extended_object_presentation$: {role: attr_scalar, type: sys_string100},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            sites$: {role: attr_ref_list, type: md_site},
        } as const satisfies SpecStaticFields<Md_exchange_plan>),
        instanceFields$: () => ({predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar}} as const satisfies SpecFields<Md_exchange_plan>),
    } as const satisfies MdModelClassSpec<Md_exchange_plan>)
}

export type Md_chart_of_accounts = typeof md_chart_of_accounts
export class md_chart_of_accounts extends md_persistent {
    declare private readonly md_chart_of_accounts_brand_$: void
    declare code$: string
    declare account_type$: sys_account_type

    getCodeOrder$(): string {
        const chart$ = this.metadata_$ as Md_chart_of_accounts
        return accountingCodeOrder$(this.code$, chart$.code_mask$)
    }

    declare predefined_name$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly auto_numbering$: boolean | null
    declare static readonly check_unique$: boolean | null
    declare static readonly codes_series$: sys_codes_series
    declare static readonly code_mask$: string
    declare static readonly auto_order_by_code$: boolean
    declare static readonly order_length$: number
    declare static readonly max_ext_dimension_count$: number
    declare static readonly ext_dimension_types_plan$: Md_characteristic_type_plan | null
    declare static readonly accounting_flags_$?: () => readonly attr_field[]
    declare static readonly ext_dimension_accounting_flags_$?: () => readonly attr_field[]

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({
            code$: -76,
            description$: "Chart of Accounts",
            icon$: bookOpenOutline,
            code_mask$: "",
            auto_order_by_code$: true,
            order_length$: 10,
            max_ext_dimension_count$: 3,
        } as const satisfies SpecStatic<Md_chart_of_accounts>),
        staticFields$: () => ({
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            sites$: {role: attr_ref_list, type: md_site},
            auto_numbering$: {role: attr_scalar, type: sys_bool_null, description$: "Auto numbering"},
            check_unique$: {role: attr_scalar, type: sys_bool_null, description$: "Check unique"},
            codes_series$: {role: attr_memory, type: sys_codes_series},
            code_mask$: {role: attr_scalar, type: sys_string100, description$: "Code Mask"},
            auto_order_by_code$: {role: attr_scalar, type: sys_bool, description$: "Auto Order by Code"},
            order_length$: {role: attr_scalar, type: sys_integer, description$: "Order Length"},
            max_ext_dimension_count$: {role: attr_scalar, type: sys_integer, description$: "Max Ext Dimension Count"},
            ext_dimension_types_plan$: {role: attr_type, type: md_characteristic_type_plan, description$: "Ext Dimension Types Plan"},
        } as const satisfies SpecStaticFields<Md_chart_of_accounts>),
        instanceFields$: () => ({predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar}} as const satisfies SpecFields<Md_chart_of_accounts>),
    } as const satisfies MdModelClassSpec<Md_chart_of_accounts>)
}

export type Md_settings = typeof md_settings
export class md_settings extends md_object_with_empty {
    declare private readonly md_settings_brand_$: void
    declare predefined_name$: string
    declare description$: string
    declare static readonly sites$: attr_list_wrapper<typeof md_site>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        static$: () => ({to_string$: (value$: md_object) => value$.metadata_$.description$} as const satisfies SpecStatic<Md_settings>),
        staticFieldValues$: () => ({code$: -21, description$: "Setting", icon$: cog} as const satisfies SpecStatic<Md_settings>),
        staticFields$: () => ({sites$: {role: attr_ref_list, type: md_site}} as const satisfies SpecStaticFields<Md_settings>),
        instanceFields$: () => ({predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar}, description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Md_settings>),
    } as const satisfies MdModelClassSpec<Md_settings>)
}

export type Md_info_register = typeof md_info_register
export class md_info_register extends md_object {
    static readonly is_register_class_$ = true
    declare static readonly route_path$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly list_row_height$: number
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly periodicity$: sys_info_register_periodicity
    declare static readonly enable_totals_slice_first$: boolean
    declare static readonly enable_totals_slice_last$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -22, description$: "Info Register", icon$: tableSearch} as const satisfies SpecStatic<Md_info_register>),
        staticFields$: () => ({
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            list_row_height$: {role: attr_scalar, type: sys_integer, description$: "Default List Row Height (px)"},
            sites$: {role: attr_ref_list, type: md_site},
            periodicity$: {role: attr_memory, type: sys_info_register_periodicity},
            enable_totals_slice_first$: {role: attr_scalar, type: sys_bool},
            enable_totals_slice_last$: {role: attr_scalar, type: sys_bool},
        } as const satisfies SpecStaticFields<Md_info_register>),
    } as const satisfies MdModelClassSpec<Md_info_register>)
}

export type Md_independent_info_register = typeof md_independent_info_register
export type CharacteristicValueEditor$ = {
    readonly property$: attr_field
    readonly value$: attr_field
    readonly choices_type$?: Md_catalog
}
/** Independent records identified by their dimensions and, for calendar registers, the start of the period. */
export class md_independent_info_register extends md_object {
    static readonly is_register_class_$ = true
    declare static readonly route_path$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly list_row_height$: number
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly periodicity$: sys_info_register_periodicity
    declare static readonly enable_totals_slice_first$: boolean
    declare static readonly enable_totals_slice_last$: boolean
    declare static readonly main_filter_on_period$: U<Sys_bool_null>
    declare static readonly characteristic_editor_$?: () => CharacteristicValueEditor$

    static read_records_$<Class$ extends typeof md_independent_info_register>(this: Class$, filter$: IndependentRegisterFilter$<InstanceType<Class$>> = {}): Promise<InstanceType<Class$>[]> {
        return independentRegisterRequest$(this, filter$)
    }

    static slice_last_$<Class$ extends typeof md_independent_info_register>(this: Class$, at$?: Date | sys_register_boundary,
        filter$: IndependentRegisterFilter$<InstanceType<Class$>> = {}, inclusive$?: boolean) {
        return independentRegisterRequest$(this, filter$, "slice_last", at$, inclusive$)
    }

    static slice_first_$<Class$ extends typeof md_independent_info_register>(this: Class$, at$?: Date | sys_register_boundary,
        filter$: IndependentRegisterFilter$<InstanceType<Class$>> = {}, inclusive$?: boolean) {
        return independentRegisterRequest$(this, filter$, "slice_first", at$, inclusive$)
    }

    static get_last_$<Class$ extends typeof md_independent_info_register>(this: Class$, at$?: Date | sys_register_boundary,
        dimensions$: IndependentRegisterFilter$<InstanceType<Class$>> = {}) {
        return independentRegisterExtreme$(this, "slice_last", at$, dimensions$)
    }
    static get_first_$<Class$ extends typeof md_independent_info_register>(this: Class$, at$?: Date | sys_register_boundary,
        dimensions$: IndependentRegisterFilter$<InstanceType<Class$>> = {}) {
        return independentRegisterExtreme$(this, "slice_first", at$, dimensions$)
    }

    static create_record_manager_$<Class$ extends typeof md_independent_info_register>(
        this: Class$,
        value$?: Partial<InstanceType<Class$>>,
        exactKey$?: Record<string, unknown>,
    ) {
        return createIndependentRegisterRecordManager$(this, value$, exactKey$)
    }

    static create_record_set_$<Class$ extends typeof md_independent_info_register>(
        this: Class$,
        filter$: IndependentRegisterFilter$<InstanceType<Class$>> = {},
    ) {
        return new sys_information_register_record_set(this, filter$)
    }

    static load_record_$<Class$ extends typeof md_independent_info_register>(this: Class$, key$: Record<string, unknown>) {
        return independentRegisterLoad$(this, key$)
    }

    static create_record_$<Class$ extends typeof md_independent_info_register>(this: Class$, candidate$: InstanceType<Class$>) {
        return independentRegisterCreate$(this, candidate$)
    }

    static update_record_$<Class$ extends typeof md_independent_info_register>(this: Class$,
        original$: IndependentRegisterSnapshot$<InstanceType<Class$>>, candidate$: InstanceType<Class$>) {
        return independentRegisterUpdate$(this, original$, candidate$)
    }

    static delete_record_$<Class$ extends typeof md_independent_info_register>(this: Class$,
        original$: IndependentRegisterSnapshot$<InstanceType<Class$>>) {
        return independentRegisterDelete$(this, original$)
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -60, description$: "Independent Info Register", icon$: tableSearch} as const satisfies SpecStatic<Md_independent_info_register>),
        staticFields$: () => ({
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            list_row_height$: {role: attr_scalar, type: sys_integer, description$: "Default List Row Height (px)"},
            sites$: {role: attr_ref_list, type: md_site},
            periodicity$: {role: attr_memory, type: sys_info_register_periodicity},
            enable_totals_slice_first$: {role: attr_scalar, type: sys_bool},
            enable_totals_slice_last$: {role: attr_scalar, type: sys_bool},
            main_filter_on_period$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Include period in main filter"},
        } as const satisfies SpecStaticFields<Md_independent_info_register>),
    } as const satisfies MdModelClassSpec<Md_independent_info_register>)
}

export type Md_accumulation_register = typeof md_accumulation_register
export class md_accumulation_register extends md_object {
    static readonly is_register_class_$ = true
    declare static readonly route_path$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly list_row_height$: number
    declare static readonly sites$: attr_list_wrapper<typeof md_site>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -23, description$: "Accumulation Register", icon$: databaseArrowDown} as const satisfies SpecStatic<Md_accumulation_register>),
        staticFields$: () => ({
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            list_row_height$: {role: attr_scalar, type: sys_integer, description$: "Default List Row Height (px)"},
            sites$: {role: attr_ref_list, type: md_site},
        } as const satisfies SpecStaticFields<Md_accumulation_register>),
    } as const satisfies MdModelClassSpec<Md_accumulation_register>)
}

export type Md_turnover_register = typeof md_turnover_register
export class md_turnover_register extends md_object {
    static readonly is_register_class_$ = true
    declare static readonly route_path$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly list_row_height$: number
    declare static readonly sites$: attr_list_wrapper<typeof md_site>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -24, description$: "Turnover Register", icon$: databaseSync} as const satisfies SpecStatic<Md_turnover_register>),
        staticFields$: () => ({
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            list_row_height$: {role: attr_scalar, type: sys_integer, description$: "Default List Row Height (px)"},
            sites$: {role: attr_ref_list, type: md_site},
        } as const satisfies SpecStaticFields<Md_turnover_register>),
    } as const satisfies MdModelClassSpec<Md_turnover_register>)
}

export type MetadataScope$ = "configuration" | "site"

/** Only visible physical field codes. Server callbacks, flags and predefined values stay in the configuration. */
export type AccountingSiteLayout$ = {
    readonly dimensions$: readonly (readonly number[])[]
    readonly resources$: readonly (readonly number[])[]
    readonly slots$: readonly (readonly [number, number])[]
}

export type AccountingRegisterDimensionBinding$ = {
    readonly deny_incomplete_values$?: boolean
    readonly name$: string
    readonly balance$: boolean
    readonly field$?: attr_field
    readonly dr$?: attr_field
    readonly cr$?: attr_field
    readonly accounting_flag$?: attr_field
}

export type AccountingRegisterResourceBinding$ = {
    readonly name$: string
    readonly balance$: boolean
    readonly field$?: attr_field
    readonly dr$?: attr_field
    readonly cr$?: attr_field
    readonly accounting_flag$?: attr_field
    readonly ext_dimension_accounting_flag$?: attr_field
}

export type AccountingRegisterExtDimSlotBinding$ = {
    readonly kind$: attr_field
    readonly value$: attr_field
}

export type AccountingRegisterBinding$ = {
    readonly dimensions$: readonly AccountingRegisterDimensionBinding$[]
    readonly resources$: readonly AccountingRegisterResourceBinding$[]
    readonly ext_dimensions_dr$?: readonly AccountingRegisterExtDimSlotBinding$[]
    readonly ext_dimensions_cr$?: readonly AccountingRegisterExtDimSlotBinding$[]
    readonly ext_dimensions$?: readonly AccountingRegisterExtDimSlotBinding$[]
}

export type Md_accounting_register = typeof md_accounting_register
export class md_accounting_register extends md_object {
    static readonly is_register_class_$ = true
    declare static readonly route_path$: string
    declare static readonly list_presentation$: string
    declare static readonly extended_list_presentation$: string
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sub_system$: md_subsystem
    declare static readonly list_row_height$: number
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly chart_of_accounts$: Md_chart_of_accounts
    declare static readonly correspondence$: boolean
    declare static readonly period_adjustment_length$: number
    declare static readonly enable_totals_splitting$: boolean
    declare static readonly accounting_layout_$?: AccountingSiteLayout$
    declare static readonly accounting_binding_$?: () => AccountingRegisterBinding$

    static create_record_set_$<T extends Md_accounting_register>(this: T, operation$?: AccountingRecordOperation$) {
        return new sys_accounting_register_record_set(this, operation$)
    }

    static create_record_key_$<T extends Md_accounting_register>(this: T, recorder$: Parameters<typeof accountingRecordKey$<T>>[1], rn$: number) {
        return accountingRecordKey$(this, recorder$, rn$)
    }

    static async select_by_recorder_$<T extends Md_accounting_register>(this: T, operation$: AccountingRecordOperation$,
        recorder$: Parameters<typeof accountingRecordKey$<T>>[1]) {
        const set$ = this.create_record_set_$(operation$)
        set$.filter$.recorder$.set_$(recorder$)
        return [...await set$.read_$()]
    }

    static select_$<T extends Md_accounting_register>(this: T, operation$: AccountingRecordOperation$, ...args$: AccountingSelection$<T>) {
        return this.create_record_set_$(operation$).select_$(...args$)
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({
            code$: -77,
            description$: "Accounting Register",
            icon$: databaseSync,
            correspondence$: true,
            period_adjustment_length$: 0,
            enable_totals_splitting$: false,
        } as const satisfies SpecStatic<Md_accounting_register>),
        staticFields$: () => ({
            route_path$: {role: attr_scalar, type: sys_string100, description$: "Route Path"},
            list_presentation$: {role: attr_scalar, type: sys_string100},
            extended_list_presentation$: {role: attr_scalar, type: sys_string100},
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sub_system$: {role: attr_memory, type: md_subsystem},
            list_row_height$: {role: attr_scalar, type: sys_integer, description$: "Default List Row Height (px)"},
            sites$: {role: attr_ref_list, type: md_site},
            chart_of_accounts$: {role: attr_type, type: md_chart_of_accounts, description$: "Chart of Accounts"},
            correspondence$: {role: attr_scalar, type: sys_bool, description$: "Correspondence"},
            period_adjustment_length$: {role: attr_scalar, type: sys_integer, description$: "Period Adjustment Length"},
            enable_totals_splitting$: {role: attr_scalar, type: sys_bool, description$: "Enable Totals Splitting"},
        } as const satisfies SpecStaticFields<Md_accounting_register>),
    } as const satisfies MdModelClassSpec<Md_accounting_register>)
}

export type Md_ref_union = typeof md_ref_union
export class md_ref_union extends md_union {
    declare static types$: Md_persistent

    static spec_$ = /* @__PURE__ */ registerType(this, {
        types$: () => ([md_catalog, md_document, md_enum, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts] as const satisfies SpecTypes<Md_ref_union>),
        staticFieldValues$: () => ({code$: -25, description$: "Reference Union", icon$: __IS_DEV__ ? linkVariant : undefined} as const satisfies SpecStatic<Md_ref_union>),
    } as const satisfies MdModelClassSpec<Md_ref_union>)
}

export type Md_memory_union = typeof md_memory_union
export class md_memory_union extends md_union {
    declare static types$: Md_memory_object

    static spec_$ = /* @__PURE__ */ registerType(this, {
        types$: () => ([md_memory_object] as const satisfies SpecTypes<Md_memory_union>),
        staticFieldValues$: () => ({code$: -26, description$: "Memory Union", icon$: __IS_DEV__ ? memory : undefined} as const satisfies SpecStatic<Md_memory_union>),
    } as const satisfies MdModelClassSpec<Md_memory_union>)
}

export type Md_scalar_ref_union = typeof md_scalar_ref_union
export class md_scalar_ref_union extends md_union {
    declare static types$: (Md_boolean | Md_number | Md_string | Md_temporal | Md_persistent)
    declare static readonly characteristic_string_types$: attr_type_list_wrapper<Md_string>
    declare static readonly characteristic_number_types$: attr_type_list_wrapper<Md_number>
    static spec_$ = /* @__PURE__ */ registerType(this, {
        types$: () => ([md_boolean, md_number, md_string, md_temporal, md_catalog, md_document, md_enum, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts] as const satisfies SpecTypes<Md_scalar_ref_union>),
        staticFields$: () => ({
            characteristic_string_types$: {role: attr_type_list, type: md_string},
            characteristic_number_types$: {role: attr_type_list, type: md_number},
        } as const satisfies SpecStaticFields<Md_scalar_ref_union>),
        staticFieldValues$: () => ({code$: -27, description$: "Scalar/Reference Union", icon$: __IS_DEV__ ? sourceMerge : undefined} as const satisfies SpecStatic<Md_scalar_ref_union>),
    } as const satisfies MdModelClassSpec<Md_scalar_ref_union>)
}

export type Md_trigger = typeof md_trigger
export class md_trigger extends md_object_with_empty {
    declare predefined_name$: string
    declare code$: number
    declare description$: string
    declare trigger_type$: sys_trigger_type
    declare event_source$: attr_type_list_wrapper<Md_root>
    declare in_type$: Md_memory_object | null
    declare out_type$: Md_memory_object | null
    declare sites$: attr_list_wrapper<typeof md_site>
    declare handler$: string
    declare sql_library$: sys_sql_library
    declare exchange_operation$: sys_exchange_operation

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -28, description$: "Trigger", icon$: __IS_DEV__ ? lightningBoltOutline : undefined} as const satisfies SpecStatic<Md_trigger>),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar},
            code$: {role: attr_scalar, type: sys_integer},
            description$: {role: attr_scalar, type: sys_string100},
            trigger_type$: {role: attr_memory, type: sys_trigger_type},
            event_source$: {role: attr_type_list, type: md_root},
            in_type$: {role: attr_type, type: md_memory_object},
            out_type$: {role: attr_type, type: md_memory_object},
            sites$: {role: attr_ref_list, type: md_site},
            handler$: {role: attr_scalar, type: sys_string},
            exchange_operation$: {role: attr_memory, type: sys_exchange_operation, description$: "Exchange operation"},
            sql_library$: {role: attr_memory, type: sys_sql_library, description$: "SQL library"},
        } as const satisfies SpecFields<Md_trigger>),
    } as const satisfies MdModelClassSpec<Md_trigger>)
}

export type Sys_enum = typeof sys_enum
export class sys_enum extends md_object_with_empty {

    declare readonly id$: number
    declare readonly description$: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        instanceFields$: () => ({id$: {role: attr_scalar, type: sys_integer}, description$: {role: attr_scalar, type: sys_string100}} as const satisfies SpecFields<Sys_enum>),
        static$: () => ({to_string$: descriptionRepresentation$} as const satisfies SpecStatic<Sys_enum>),
        staticFieldValues$: () => ({code$: -29, description$: "System Enumeration"} as const satisfies SpecStatic<Sys_enum>),
    } as const satisfies MdModelClassSpec<Sys_enum>)
}

export type Sys_sql_library = typeof sys_sql_library
export class sys_sql_library extends sys_enum {
    declare static readonly none$: sys_sql_library
    declare static readonly mcp$: sys_sql_library
    declare static readonly mcp_finalize$: sys_sql_library
    declare static readonly view_ai$: sys_sql_library
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -65, description$: "SQL library"} as const satisfies SpecStatic<Sys_sql_library>),
        values$: () => ({none$: {id$: 0, description$: "None"}, mcp$: {id$: 1, description$: "MCP"}, mcp_finalize$: {id$: 2, description$: "MCP session binding"}, view_ai$: {id$: 3, description$: "View AI"}} as const satisfies SpecValues<Sys_sql_library>),
    } as const satisfies MdModelClassSpec<Sys_sql_library>)
}

export type Ui_enum_folders_and_items = typeof ui_enum_folders_and_items
export class ui_enum_folders_and_items extends sys_enum {
    declare static readonly auto$: ui_enum_folders_and_items
    declare static readonly folders$: ui_enum_folders_and_items
    declare static readonly folders_and_items$: ui_enum_folders_and_items
    declare static readonly items$: ui_enum_folders_and_items
    declare static readonly values$: Record<DollarKey, ui_enum_folders_and_items>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "FoldersAndItems"} as const satisfies SpecStatic<Ui_enum_folders_and_items>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, folders$: {id$: 2, description$: "Folders"}, folders_and_items$: {id$: 3, description$: "Folders and items"}, items$: {id$: 4, description$: "Items"}} as const satisfies SpecValues<Ui_enum_folders_and_items>),
    } as const satisfies MdModelClassSpec<Ui_enum_folders_and_items>)
}

export class sys_attribute_use extends sys_enum {
    declare static readonly for_item$: sys_attribute_use
    declare static readonly for_folder$: sys_attribute_use
    declare static readonly for_folder_and_item$: sys_attribute_use

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -82, description$: "Attribute use"}),
        values$: () => ({
            for_item$: {id$: 0, description$: "For item"},
            for_folder$: {id$: 1, description$: "For folder"},
            for_folder_and_item$: {id$: 2, description$: "For folder and item"},
        }),
    } as const satisfies MdModelClassSpec<typeof sys_attribute_use>)
}

export type Sys_field_indexing = typeof sys_field_indexing
export class sys_field_indexing extends sys_enum {
    declare static readonly auto$: sys_field_indexing
    declare static readonly no$: sys_field_indexing
    declare static readonly yes$: sys_field_indexing
    declare static readonly with_additional_ordering$: sys_field_indexing

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -62, description$: "Field Indexing"} as const satisfies SpecStatic<Sys_field_indexing>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, no$: {id$: 1, description$: "No"}, yes$: {id$: 2, description$: "Yes"}, with_additional_ordering$: {id$: 3, description$: "With additional ordering"}} as const satisfies SpecValues<Sys_field_indexing>),
    } as const satisfies MdModelClassSpec<Sys_field_indexing>)
}

export type Sys_info_register_field_kind = typeof sys_info_register_field_kind
export class sys_info_register_field_kind extends sys_enum {
    declare static readonly attribute$: sys_info_register_field_kind
    declare static readonly dimension$: sys_info_register_field_kind
    declare static readonly resource$: sys_info_register_field_kind

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -61, description$: "Info Register Field Kind"} as const satisfies SpecStatic<Sys_info_register_field_kind>),
        values$: () => ({attribute$: {id$: 0, description$: "Attribute"}, dimension$: {id$: 1, description$: "Dimension"}, resource$: {id$: 2, description$: "Resource"}} as const satisfies SpecValues<Sys_info_register_field_kind>),
    } as const satisfies MdModelClassSpec<Sys_info_register_field_kind>)
}

export type Sys_info_register_periodicity = typeof sys_info_register_periodicity
export class sys_info_register_periodicity extends sys_enum {
    declare static readonly nonperiodic$: sys_info_register_periodicity
    declare static readonly second$: sys_info_register_periodicity
    declare static readonly day$: sys_info_register_periodicity
    declare static readonly month$: sys_info_register_periodicity
    declare static readonly quarter$: sys_info_register_periodicity
    declare static readonly year$: sys_info_register_periodicity
    declare static readonly recorder_position$: sys_info_register_periodicity

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -64, description$: "Information Register Periodicity"} as const satisfies SpecStatic<Sys_info_register_periodicity>),
        values$: () => ({
            nonperiodic$: {id$: 0, description$: "Nonperiodic"},
            second$: {id$: 1, description$: "Second"},
            day$: {id$: 2, description$: "Day"},
            month$: {id$: 3, description$: "Month"},
            quarter$: {id$: 4, description$: "Quarter"},
            year$: {id$: 5, description$: "Year"},
            recorder_position$: {id$: 6, description$: "Recorder position"},
        } as const satisfies SpecValues<Sys_info_register_periodicity>),
    } as const satisfies MdModelClassSpec<Sys_info_register_periodicity>)
}

export type Sys_auto_change_record = typeof sys_auto_change_record
export class sys_auto_change_record extends sys_enum {
    declare static readonly allow$: sys_auto_change_record
    declare static readonly deny$: sys_auto_change_record

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -71, description$: "Automatic change registration"} as const satisfies SpecStatic<Sys_auto_change_record>),
        values$: () => ({
            allow$: {id$: 0, description$: "Allow"},
            deny$: {id$: 1, description$: "Deny"},
        } as const satisfies SpecValues<Sys_auto_change_record>),
    } as const satisfies MdModelClassSpec<Sys_auto_change_record>)
}

export type Sys_allowed_message_no = typeof sys_allowed_message_no
export class sys_allowed_message_no extends sys_enum {
    declare static readonly greater$: sys_allowed_message_no
    declare static readonly next$: sys_allowed_message_no
    declare static readonly any$: sys_allowed_message_no

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -72, description$: "Message number policy"} as const satisfies SpecStatic<Sys_allowed_message_no>),
        values$: () => ({
            greater$: {id$: 0, description$: "Greater"},
            next$: {id$: 1, description$: "Next"},
            any$: {id$: 2, description$: "Any"},
        } as const satisfies SpecValues<Sys_allowed_message_no>),
    } as const satisfies MdModelClassSpec<Sys_allowed_message_no>)
}

export type Sys_exchange_operation = typeof sys_exchange_operation
export class sys_exchange_operation extends sys_enum {
    declare static readonly ordinary$: sys_exchange_operation
    declare static readonly export$: sys_exchange_operation
    declare static readonly import$: sys_exchange_operation

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -74, description$: "Exchange operation"} as const satisfies SpecStatic<Sys_exchange_operation>),
        values$: () => ({
            ordinary$: {id$: 0, description$: "Ordinary"},
            export$: {id$: 1, description$: "Export"},
            import$: {id$: 2, description$: "Import"},
        } as const satisfies SpecValues<Sys_exchange_operation>),
    } as const satisfies MdModelClassSpec<Sys_exchange_operation>)
}

export type Sys_account_type = typeof sys_account_type
export class sys_account_type extends sys_enum {
    declare static readonly active$: sys_account_type
    declare static readonly passive$: sys_account_type
    declare static readonly active_passive$: sys_account_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -78, description$: "Account Type"} as const satisfies SpecStatic<Sys_account_type>),
        values$: () => ({
            active$: {id$: 0, description$: "Active"},
            passive$: {id$: 1, description$: "Passive"},
            active_passive$: {id$: 2, description$: "ActivePassive"},
        } as const satisfies SpecValues<Sys_account_type>),
    } as const satisfies MdModelClassSpec<Sys_account_type>)
}

export type Sys_accounting_record_type = typeof sys_accounting_record_type
export class sys_accounting_record_type extends sys_enum {
    declare static readonly debit$: sys_accounting_record_type
    declare static readonly credit$: sys_accounting_record_type

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -73, description$: "Accounting Record Type"} as const satisfies SpecStatic<Sys_accounting_record_type>),
        values$: () => ({
            debit$: {id$: 0, description$: "Debit"},
            credit$: {id$: 1, description$: "Credit"},
        } as const satisfies SpecValues<Sys_accounting_record_type>),
    } as const satisfies MdModelClassSpec<Sys_accounting_record_type>)
}

export class sys_document_write_mode extends sys_enum {
    declare private readonly document_write_mode_brand_$: void
    declare static readonly save$: sys_document_write_mode
    declare static readonly post$: sys_document_write_mode
    declare static readonly undo$: sys_document_write_mode

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2592, description$: "Document write mode"} as const satisfies SpecStatic<typeof sys_document_write_mode>),
        values$: () => ({
            save$: {id$: 0, description$: "Save"},
            post$: {id$: 1, description$: "Post"},
            undo$: {id$: 2, description$: "Cancel posting"},
        } as const satisfies SpecValues<typeof sys_document_write_mode>),
    } as const satisfies MdModelClassSpec<typeof sys_document_write_mode>)
}

export type Sys_trigger_type = typeof sys_trigger_type
export class sys_trigger_type extends sys_enum {
    declare static readonly empty_value_$: sys_trigger_type
    declare static readonly posting$: sys_trigger_type
    declare static readonly undo_posting$: sys_trigger_type
    declare static readonly before_delete$: sys_trigger_type
    declare static readonly on_delete$: sys_trigger_type
    declare static readonly before_write$: sys_trigger_type
    declare static readonly on_write$: sys_trigger_type
    declare static readonly on_client_application_start$: sys_trigger_type
    declare static readonly on_user_request$: sys_trigger_type
    declare static readonly on_configuration_saved$: sys_trigger_type
    declare static readonly on_configuration_pre_policies$: sys_trigger_type
    declare static readonly custom_trigger$: sys_trigger_type
    declare static readonly api$: sys_trigger_type
    declare static readonly before_view$: sys_trigger_type
    declare static readonly rls_select_permissive$: sys_trigger_type
    declare static readonly rls_select_restrictive$: sys_trigger_type
    declare static readonly rls_insert_permissive$: sys_trigger_type
    declare static readonly rls_insert_restrictive$: sys_trigger_type
    declare static readonly rls_update_permissive$: sys_trigger_type
    declare static readonly rls_update_restrictive$: sys_trigger_type
    declare static readonly rls_delete_permissive$: sys_trigger_type
    declare static readonly rls_delete_restrictive$: sys_trigger_type
    declare static readonly values$: Record<DollarKey, sys_trigger_type>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -59, description$: "Trigger Type"} as const satisfies SpecStatic<Sys_trigger_type>),
        values$: () => ({
            before_write$: {id$: 0, description$: "BeforeWrite"},
            on_write$: {id$: 1, description$: "OnWrite"},
            before_delete$: {id$: 15, description$: "BeforeDelete"},
            on_delete$: {id$: 16, description$: "OnDelete"},
            posting$: {id$: 19, description$: "Posting"},
            undo_posting$: {id$: 20, description$: "UndoPosting"},
            on_client_application_start$: {id$: 2, description$: "OnClientApplicationStart"},
            on_user_request$: {id$: 3, description$: "OnUserRequest"},
            on_configuration_saved$: {id$: 4, description$: "OnConfigurationSaved"},
            on_configuration_pre_policies$: {id$: 8, description$: "OnConfigurationPrePolicies"},
            custom_trigger$: {id$: 5, description$: "CustomTrigger"},
            api$: {id$: 17, description$: "API"},
            before_view$: {id$: 18, description$: "BeforeView"},
            rls_select_permissive$: {id$: 6, description$: "RlsSelectPermissive"},
            rls_select_restrictive$: {id$: 7, description$: "RlsSelectRestrictive"},
            rls_insert_permissive$: {id$: 9, description$: "RlsInsertPermissive"},
            rls_insert_restrictive$: {id$: 10, description$: "RlsInsertRestrictive"},
            rls_update_permissive$: {id$: 11, description$: "RlsUpdatePermissive"},
            rls_update_restrictive$: {id$: 12, description$: "RlsUpdateRestrictive"},
            rls_delete_permissive$: {id$: 13, description$: "RlsDeletePermissive"},
            rls_delete_restrictive$: {id$: 14, description$: "RlsDeleteRestrictive"},
        } as const satisfies SpecValues<Sys_trigger_type>),
    } as const satisfies MdModelClassSpec<Sys_trigger_type>)
}

export type Sys_temporal_kind = typeof sys_temporal_kind
export class sys_temporal_kind extends sys_enum {
    declare static readonly date$: sys_temporal_kind
    declare static readonly date_time$: sys_temporal_kind
    declare static readonly time$: sys_temporal_kind
    declare static readonly timestamp$: sys_temporal_kind
    declare static readonly month$: sys_temporal_kind
    declare static readonly quarter$: sys_temporal_kind
    declare static readonly year$: sys_temporal_kind
    declare static readonly values$: Record<DollarKey, sys_temporal_kind>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -30, description$: "Temporal Kind"} as const satisfies SpecStatic<Sys_temporal_kind>),
        values$: () => ({
            date$: {id$: 0, description$: "Date"},
            date_time$: {id$: 6, description$: "Date and time"},
            time$: {id$: 1, description$: "Time"},
            timestamp$: {id$: 2, description$: "Timestamp"},
            month$: {id$: 3, description$: "Month"},
            quarter$: {id$: 4, description$: "Quarter"},
            year$: {id$: 5, description$: "Year"}
        } as const satisfies SpecValues<Sys_temporal_kind>),
    } as const satisfies MdModelClassSpec<Sys_temporal_kind>)
}

export type Sys_include_in_interface = typeof sys_include_in_interface
export class sys_include_in_interface extends sys_enum {
    declare static readonly auto$: sys_include_in_interface
    declare static readonly yes$: sys_include_in_interface
    declare static readonly no$: sys_include_in_interface
    declare static readonly route_only$: sys_include_in_interface
    declare static readonly values$: Record<DollarKey, sys_include_in_interface>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -31, description$: "Include In Interface"} as const satisfies SpecStatic<Sys_include_in_interface>),
        values$: () => ({
            auto$: {id$: 0, description$: "Auto"},
            yes$: {id$: 1, description$: "Yes"},
            no$: {id$: 2, description$: "No"},
            route_only$: {id$: 3, description$: "Route Only"}
        } as const satisfies SpecValues<Sys_include_in_interface>),
    } as const satisfies MdModelClassSpec<Sys_include_in_interface>)
}

export class sys_command_group_category extends sys_enum {
    declare static readonly navigation$: sys_command_group_category
    declare static readonly form_command_bar$: sys_command_group_category
    declare static readonly form_navigation$: sys_command_group_category
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2560, description$: "Command Group Category"}),
        values$: () => ({
            navigation$: {id$: 1, description$: "Navigation"},
            form_command_bar$: {id$: 2, description$: "Form command bar"},
            form_navigation$: {id$: 3, description$: "Form navigation"},
        } as const satisfies SpecValues<typeof sys_command_group_category>),
    } as const satisfies MdModelClassSpec<typeof sys_command_group_category>)
}

export class md_command_group extends md_object_with_empty {
    declare predefined_name$: string
    declare description$: string
    declare comment$: string
    declare category$: sys_command_group_category
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2561, description$: "Command group", icon$: folderPlayOutline}),
        static$: () => ({to_string$: descriptionRepresentation$}),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar, description$: "Name"},
            description$: {role: attr_scalar, type: sys_string100, description$: "Synonym"},
            comment$: {role: attr_scalar, type: sys_string1000, description$: "Comment"},
            category$: {role: attr_memory, type: sys_command_group_category, description$: "Category"},
        } as const satisfies SpecFields<typeof md_command_group>),
    } as const satisfies MdModelClassSpec<typeof md_command_group>)
}

export class md_document_numerator extends md_object_with_empty {
    declare predefined_name$: string
    declare code$: number
    declare description$: string
    declare code_type$: Md_scalars | null
    declare codes_periodicity$: sys_codes_periodicity
    declare check_unique$: boolean | null
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2590, description$: "Document numerator", icon$: fileDocument}),
        static$: () => ({to_string$: descriptionRepresentation$}),
        instanceFields$: () => ({
            predefined_name$: {role: attr_scalar, type: sys_pg_name_dollar, description$: "Name"},
            code$: {role: attr_scalar, type: sys_integer},
            description$: {role: attr_scalar, type: sys_string100, description$: "Synonym"},
            code_type$: {role: attr_type, type: md_scalars, description$: "Code type"},
            codes_periodicity$: {role: attr_memory, type: sys_codes_periodicity, description$: "Codes periodicity"},
            check_unique$: {role: attr_scalar, type: sys_bool_null, description$: "Check unique"},
        } as const satisfies SpecFields<typeof md_document_numerator>),
    } as const satisfies MdModelClassSpec<typeof md_document_numerator>)
}

/** A metadata choice between a system enumeration member and a configuration-owned numerator. */
export class sys_document_codes_periodicity extends md_root {
    static get empty_value_$() { return sys_codes_periodicity.non_periodical$ }
    static readonly adjust_value$ = (value$?: unknown, root$?: Md_root) => {
        if (value$ == null) return sys_codes_periodicity.non_periodical$
        if (Array.isArray(value$) && value$.length === 2) {
            const owner$ = value$[0] === sys_codes_periodicity.code$ ? sys_codes_periodicity
                : metadataTypeByCode$(value$[0], md_document_numerator, root$)
            const match$ = Object.values(owner$.values_$).find(member$ => member$ instanceof md_document_numerator
                ? member$.code$ === value$[1] : member$ instanceof sys_codes_periodicity && member$.id$ === value$[1])
            if (match$ instanceof md_document_numerator || match$ instanceof sys_codes_periodicity) return match$
        }
        if (value$ instanceof md_document_numerator || value$ instanceof sys_codes_periodicity) return value$
        throw new Error("Expected a codes periodicity or a document numerator")
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2591, description$: "Document codes periodicity"}),
    } as const satisfies MdModelClassSpec<typeof sys_document_codes_periodicity>)
}

export class sys_template_kind extends sys_enum {
    declare static readonly spreadsheet$: sys_template_kind
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -81, description$: "Print template kind"}),
        values$: () => ({spreadsheet$: {id$: 1, description$: "Spreadsheet"}})
    } as const satisfies MdModelClassSpec<typeof sys_template_kind>)
}

export class sys_command_group extends md_command_group {
    declare static readonly create_based_on$: sys_command_group
    declare static readonly print$: sys_command_group
    declare static readonly reports$: sys_command_group
    declare static readonly go_to$: sys_command_group
    declare static readonly service$: sys_command_group
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2562, description$: "Standard command groups"}),
        values$: () => ({
            create_based_on$: {description$: "Create based on", category$: sys_command_group_category.form_command_bar$},
            print$: {description$: "Print", category$: sys_command_group_category.form_command_bar$},
            reports$: {description$: "Reports", category$: sys_command_group_category.form_command_bar$},
            go_to$: {description$: "Go to", category$: sys_command_group_category.form_navigation$},
            service$: {description$: "Service", category$: sys_command_group_category.navigation$},
        } as const satisfies SpecValues<typeof sys_command_group>),
    } as const satisfies MdModelClassSpec<typeof sys_command_group>)
}

export type Sys_command_parameter_usage_mode = typeof sys_command_parameter_usage_mode
export class sys_command_parameter_usage_mode extends sys_enum {
    declare static readonly independent$: sys_command_parameter_usage_mode & {readonly id$: 0}
    declare static readonly single_row$: sys_command_parameter_usage_mode & {readonly id$: 1}
    declare static readonly multi_row$: sys_command_parameter_usage_mode & {readonly id$: 2}
    declare static readonly values$: Record<DollarKey, sys_command_parameter_usage_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -32, description$: "Command Parameter Usage Mode"} as const satisfies SpecStatic<Sys_command_parameter_usage_mode>),
        values$: () => ({
            independent$: {id$: 0, description$: "Independent"},
            single_row$: {id$: 1, description$: "Single row"},
            multi_row$: {id$: 2, description$: "Multiple rows"}
        } as const satisfies SpecValues<Sys_command_parameter_usage_mode>),
    } as const satisfies MdModelClassSpec<Sys_command_parameter_usage_mode>)
}

export type Sys_command_button_representation = typeof sys_command_button_representation
export class sys_command_button_representation extends sys_enum {
    declare static readonly auto$: sys_command_button_representation
    declare static readonly picture$: sys_command_button_representation
    declare static readonly picture_and_text$: sys_command_button_representation
    declare static readonly text$: sys_command_button_representation
    declare static readonly values$: Record<DollarKey, sys_command_button_representation>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -33, description$: "Command Button Representation"} as const satisfies SpecStatic<Sys_command_button_representation>),
        values$: () => ({
            auto$: {id$: 0, description$: "Auto"},
            picture$: {id$: 1, description$: "Picture"},
            picture_and_text$: {id$: 2, description$: "Picture and text"},
            text$: {id$: 3, description$: "Text"}
        } as const satisfies SpecValues<Sys_command_button_representation>),
    } as const satisfies MdModelClassSpec<Sys_command_button_representation>)
}

export type Sys_codes_series = typeof sys_codes_series
export class sys_codes_series extends sys_enum {
    declare static readonly whole_catalog$: sys_codes_series
    declare static readonly within_owner$: sys_codes_series
    declare static readonly within_parent$: sys_codes_series
    declare static readonly values$: Record<DollarKey, sys_codes_series>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -34, description$: "Codes Series"} as const satisfies SpecStatic<Sys_codes_series>),
        values$: () => ({
            whole_catalog$: {id$: 0, description$: "Whole Catalog"},
            within_owner$: {id$: 1, description$: "Within Owner"},
            within_parent$: {id$: 2, description$: "Within Parent"}
        } as const satisfies SpecValues<Sys_codes_series>),
    } as const satisfies MdModelClassSpec<Sys_codes_series>)
}

export type Sys_string_mode = typeof sys_string_mode
export class sys_string_mode extends sys_enum {
    declare static readonly auto$: sys_string_mode
    declare static readonly password$: sys_string_mode
    declare static readonly multiline$: sys_string_mode
    declare static readonly markdown$: sys_string_mode
    declare static readonly external_edit$: sys_string_mode
    declare static readonly values$: Record<DollarKey, sys_string_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -35, description$: "String Mode"} as const satisfies SpecStatic<Sys_string_mode>),
        values$: () => ({
            auto$: {id$: 0, description$: "Auto"},
            password$: {id$: 1, description$: "Password"},
            multiline$: {id$: 2, description$: "Multiline"},
            markdown$: {id$: 3, description$: "Markdown"},
            external_edit$: {id$: 4, description$: "External Edit"}
        } as const satisfies SpecValues<Sys_string_mode>),
    } as const satisfies MdModelClassSpec<Sys_string_mode>)
}

export type Sys_codes_periodicity = typeof sys_codes_periodicity
export class sys_codes_periodicity extends sys_enum {
    declare static readonly non_periodical$: sys_codes_periodicity
    declare static readonly year$: sys_codes_periodicity
    declare static readonly quarter$: sys_codes_periodicity
    declare static readonly month$: sys_codes_periodicity
    declare static readonly day$: sys_codes_periodicity
    declare static readonly values$: Record<DollarKey, sys_codes_periodicity>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -36, description$: "Codes Periodicity"} as const satisfies SpecStatic<Sys_codes_periodicity>),
        values$: () => ({
            non_periodical$: {id$: 0, description$: "NonPeriodical"},
            year$: {id$: 1, description$: "Year"},
            quarter$: {id$: 2, description$: "Quarter"},
            month$: {id$: 3, description$: "Month"},
            day$: {id$: 4, description$: "Day"}
        } as const satisfies SpecValues<Sys_codes_periodicity>),
    } as const satisfies MdModelClassSpec<Sys_codes_periodicity>)
}

export type Sys_boolean_mode = typeof sys_boolean_mode
export class sys_boolean_mode extends sys_enum {
    declare static readonly checkbox$: sys_boolean_mode
    declare static readonly choice$: sys_boolean_mode
    declare static readonly switch$: sys_boolean_mode

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -132, description$: "Boolean mode"} as const satisfies SpecStatic<Sys_boolean_mode>),
        values$: () => ({
            checkbox$: {id$: 0, description$: "Checkbox"},
            choice$: {id$: 1, description$: "Choice list"},
            switch$: {id$: 2, description$: "Switch"},
        } as const satisfies SpecValues<Sys_boolean_mode>),
    } as const satisfies MdModelClassSpec<Sys_boolean_mode>)
}

export type Sys_number_mode = typeof sys_number_mode
export class sys_number_mode extends sys_enum {
    declare static readonly unrestricted$: sys_number_mode
    declare static readonly unsigned$: sys_number_mode
    declare static readonly checkbox$: sys_number_mode
    declare static readonly values$: Record<DollarKey, sys_number_mode>


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -37, description$: "Number Mode"} as const satisfies SpecStatic<Sys_number_mode>),
        values$: () => ({
            unrestricted$: {id$: 0, description$: "Unrestricted"},
            unsigned$: {id$: 1, description$: "Unsigned"},
            checkbox$: {id$: 2, description$: "Checkbox"}
        } as const satisfies SpecValues<Sys_number_mode>),
    } as const satisfies MdModelClassSpec<Sys_number_mode>)
}

export type Sys_blob_mode = typeof sys_blob_mode
export class sys_blob_mode extends sys_enum {
    declare static readonly data$: sys_blob_mode
    declare static readonly picture$: sys_blob_mode
    declare static readonly video$: sys_blob_mode
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -126, description$: "Blob Mode"} as const satisfies SpecStatic<Sys_blob_mode>),
        values$: () => ({data$: {id$: 0, description$: "Data"}, picture$: {id$: 1, description$: "Picture"}, video$: {id$: 2, description$: "Video"}} as const satisfies SpecValues<Sys_blob_mode>),
    } as const satisfies MdModelClassSpec<Sys_blob_mode>)
}

export type Sys_blob_image_processing = typeof sys_blob_image_processing
export class sys_blob_image_processing extends sys_enum {
    declare static readonly off$: sys_blob_image_processing
    declare static readonly source$: sys_blob_image_processing
    declare static readonly variant$: sys_blob_image_processing
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -131, description$: "Blob Image Processing"} as const satisfies SpecStatic<Sys_blob_image_processing>),
        values$: () => ({off$: {id$: 0, description$: "Off"}, source$: {id$: 1, description$: "Source"}, variant$: {id$: 2, description$: "Variant"}} as const satisfies SpecValues<Sys_blob_image_processing>),
    } as const satisfies MdModelClassSpec<Sys_blob_image_processing>)
}

export type Sys_mime_type = typeof sys_mime_type
export class sys_mime_type extends md_enum {
    static readonly folder_$ = "sys"
    declare content_type$: string
    declare static readonly binary$: sys_mime_type
    declare static readonly jpeg$: sys_mime_type
    declare static readonly png$: sys_mime_type
    declare static readonly webp$: sys_mime_type
    declare static readonly gif$: sys_mime_type
    declare static readonly avif$: sys_mime_type
    declare static readonly mp4$: sys_mime_type
    declare static readonly webm$: sys_mime_type
    declare static readonly pdf$: sys_mime_type
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -127, description$: "MIME Type"} as const satisfies SpecStatic<Sys_mime_type>),
        instanceFields$: () => ({content_type$: {role: attr_scalar, type: sys_string, code$: 1}} as const satisfies SpecFields<Sys_mime_type>),
        values$: () => ({
            binary$: {ref$: 1, description$: "Binary", content_type$: "application/octet-stream"},
            jpeg$: {ref$: 2, description$: "JPEG", content_type$: "image/jpeg"},
            png$: {ref$: 3, description$: "PNG", content_type$: "image/png"},
            webp$: {ref$: 4, description$: "WebP", content_type$: "image/webp"},
            gif$: {ref$: 5, description$: "GIF", content_type$: "image/gif"},
            avif$: {ref$: 6, description$: "AVIF", content_type$: "image/avif"},
            mp4$: {ref$: 7, description$: "MP4", content_type$: "video/mp4"},
            webm$: {ref$: 8, description$: "WebM", content_type$: "video/webm"},
            pdf$: {ref$: 9, description$: "PDF", content_type$: "application/pdf"},
        } as const satisfies SpecValues<Sys_mime_type>),
    } as const satisfies MdModelClassSpec<Sys_mime_type>)
}

export type Sys_bool = typeof sys_bool
export class sys_bool extends md_boolean {
    static readonly folder_$ = "sys"
    declare static readonly true_text$: "Yes"
    declare static readonly false_text$: "No"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -38, description$: "Boolean", true_text$: "Yes", false_text$: "No"} as const satisfies SpecStatic<Sys_bool>),
    } as const satisfies MdModelClassSpec<Sys_bool>)
}

export type Sys_number = typeof sys_number
export class sys_number extends md_number {
    static readonly folder_$ = "sys"
    declare static readonly digit_count$: 10
    declare static readonly precision$: 0
    declare static readonly mode$: Sys_number_mode["unsigned$"]
    declare static readonly min_value$: null
    declare static readonly max_value$: null


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -39, description$: "Number", digit_count$: 10, precision$: 0, mode$: sys_number_mode.unsigned$, min_value$: null, max_value$: null} as const satisfies SpecStatic<Sys_number>),
    } as const satisfies MdModelClassSpec<Sys_number>)
}

export type Sys_exchange_number = typeof sys_exchange_number
export class sys_exchange_number extends md_number {
    static readonly folder_$ = "sys"
    declare static readonly digit_count$: 10
    declare static readonly precision$: 0
    declare static readonly mode$: Sys_number_mode["unsigned$"]
    declare static readonly min_value$: null
    declare static readonly max_value$: null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -75, description$: "Message number", digit_count$: 10,
            precision$: 0, mode$: sys_number_mode.unsigned$, min_value$: null, max_value$: null} as const satisfies SpecStatic<Sys_exchange_number>),
    } as const satisfies MdModelClassSpec<Sys_exchange_number>)
}

export type Sys_integer = typeof sys_integer
export class sys_integer extends md_number {
    static readonly folder_$ = "sys"
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -40, description$: "Integer"} as const satisfies SpecStatic<Sys_integer>),
    } as const satisfies MdModelClassSpec<Sys_integer>)
}

export type Sys_string = typeof sys_string
export class sys_string extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 0
    declare static readonly fixed_char$: ""
    declare static readonly regexp$: ""


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -41, description$: "String", length$: 0, fixed_char$: "", regexp$: ""} as const satisfies SpecStatic<Sys_string>),
    } as const satisfies MdModelClassSpec<Sys_string>)
}

export type Sys_uuid = typeof sys_uuid
export class sys_uuid extends md_string {
    static readonly folder_$ = "sys"
    static readonly empty_value_$ = "00000000-0000-0000-0000-000000000000"
    static readonly pattern_$ = /^$|^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -69, description$: "UUID", length$: 36, regexp$: sys_uuid.pattern_$.source} as const satisfies SpecStatic<Sys_uuid>),
    } as const satisfies MdModelClassSpec<Sys_uuid>)
}

export function isEmptyUuidValue$(value$: unknown, type$?: Md_root | null): boolean {
    return value$ === sys_uuid.empty_value_$ && (type$ === sys_uuid ||
        !!type$ && type$.prototype instanceof md_scalar_ref_union && (type$ as Md_scalar_ref_union).type_string_$ === sys_uuid)
}

export type Sys_todo = typeof sys_todo
export class sys_todo extends md_string {
    static readonly folder_$ = "sys"
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -42, description$: "Todo"} as const satisfies SpecStatic<Sys_todo>),
    } as const satisfies MdModelClassSpec<Sys_todo>)
}

export type Sys_any_type_id = typeof sys_any_type_id
export class sys_any_type_id extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 5
    declare static readonly regexp$: "^$|^([0-9a-f]{4}|1[0-9a-f]{4})$"

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -55, description$: "Any Type ID", length$: 5, regexp$: "^$|^([0-9a-f]{4}|1[0-9a-f]{4})$"} as const satisfies SpecStatic<Sys_any_type_id>),
    } as const satisfies MdModelClassSpec<Sys_any_type_id>)
}

export type Sys_pg_name_dollar = typeof sys_pg_name_dollar
export class sys_pg_name_dollar extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 60
    declare static readonly regexp$: "^[a-z][a-z0-9_]*\\$$"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -43, description$: "PG Name", length$: 60, regexp$: "^[a-z][a-z0-9_]*\\$$"} as const satisfies SpecStatic<Sys_pg_name_dollar>),
    } as const satisfies MdModelClassSpec<Sys_pg_name_dollar>)
}

export type Sys_pg_name = typeof sys_pg_name
export class sys_pg_name extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 60
    declare static readonly regexp$: "^[a-z][a-z0-9_]*$"

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -54, description$: "PG Name Without Suffix", length$: 60, regexp$: "^[a-z][a-z0-9_]*$"} as const satisfies SpecStatic<Sys_pg_name>),
    } as const satisfies MdModelClassSpec<Sys_pg_name>)
}

export type Sys_name_255 = typeof sys_name_255
export class sys_name_255 extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 255


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -44, description$: "Name $", length$: 255} as const satisfies SpecStatic<Sys_name_255>),
    } as const satisfies MdModelClassSpec<Sys_name_255>)
}

export type Sys_string100 = typeof sys_string100
export class sys_string100 extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 100
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -45, description$: "String 100", length$: 100} as const satisfies SpecStatic<Sys_string100>),
    } as const satisfies MdModelClassSpec<Sys_string100>)
}

export type Sys_string32 = typeof sys_string32
export class sys_string32 extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 32
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -63, description$: "String 32", length$: 32} as const satisfies SpecStatic<Sys_string32>),
    } as const satisfies MdModelClassSpec<Sys_string32>)
}

export type Sys_string1000 = typeof sys_string1000
export class sys_string1000 extends md_string {
    static readonly folder_$ = "sys"
    declare static readonly length$: 1000
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -46, description$: "String 1000", length$: 1000} as const satisfies SpecStatic<Sys_string1000>),
    } as const satisfies MdModelClassSpec<Sys_string1000>)
}

export type Sys_multi_line_text = typeof sys_multi_line_text
export class sys_multi_line_text extends sys_string {
    static readonly folder_$ = "sys"
    declare static readonly multi_line$: true
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -58, description$: "Multi-line Text", multi_line$: true} as const satisfies SpecStatic<Sys_multi_line_text>),
    } as const satisfies MdModelClassSpec<Sys_multi_line_text>)
}

export type Sys_timestamp = typeof sys_timestamp
export class sys_timestamp extends md_temporal {
    static readonly folder_$ = "sys"
    declare static readonly mode$: Sys_temporal_kind["timestamp$"]
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -47, description$: "Timestamp", mode$: sys_temporal_kind.timestamp$} as const satisfies SpecStatic<Sys_timestamp>),
    } as const satisfies MdModelClassSpec<Sys_timestamp>)
}

export type Sys_any_number = typeof sys_any_number
export class sys_any_number extends md_number {
    static readonly folder_$ = "sys"
    declare static readonly digit_count$: 15
    declare static readonly precision$: 5

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -56, description$: "Any Number", digit_count$: 15, precision$: 5} as const satisfies SpecStatic<Sys_any_number>),
    } as const satisfies MdModelClassSpec<Sys_any_number>)
}

export type Sys_any_scalar_ref_union = typeof sys_any_scalar_ref_union
export class sys_any_scalar_ref_union extends md_scalar_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: Sys_bool | Sys_any_number | Sys_string | Sys_timestamp | Md_persistent

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -57, description$: "Any Scalar/Reference Value"} as const satisfies SpecStatic<Sys_any_scalar_ref_union>),
        types$: () => ([sys_bool, sys_any_number, sys_string, sys_timestamp, md_persistent] as const satisfies SpecTypes<Sys_any_scalar_ref_union>),
    } as const satisfies MdModelClassSpec<Sys_any_scalar_ref_union>)
}

export type Sys_data_time = typeof sys_data_time
export class sys_data_time extends md_temporal {
    static readonly folder_$ = "sys"
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -48, description$: "Date Time"} as const satisfies SpecStatic<Sys_data_time>),
    } as const satisfies MdModelClassSpec<Sys_data_time>)
}

export type Sys_bool_null = typeof sys_bool_null
export class sys_bool_null extends md_scalar_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: (Sys_bool)

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -49, description$: "Nullable Boolean"} as const satisfies SpecStatic<Sys_bool_null>),
        types$: () => ([sys_bool] as const satisfies SpecTypes<Sys_bool_null>),
    } as const satisfies MdModelClassSpec<Sys_bool_null>)
}

export type Sys_string_null = typeof sys_string_null
export class sys_string_null extends md_scalar_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: Sys_string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -20004, description$: "Nullable String"} as const satisfies SpecStatic<Sys_string_null>),
        types$: () => ([sys_string] as const satisfies SpecTypes<Sys_string_null>),
    } as const satisfies MdModelClassSpec<Sys_string_null>)
}

export type Sys_integer_null = typeof sys_integer_null
export class sys_integer_null extends md_scalar_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: (Sys_integer)

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -50, description$: "Nullable Integer"} as const satisfies SpecStatic<Sys_integer_null>),
        types$: () => ([sys_integer] as const satisfies SpecTypes<Sys_integer_null>),
    } as const satisfies MdModelClassSpec<Sys_integer_null>)
}
export type Md_memory_object = typeof md_memory_object

export class md_memory_object extends md_object {
    declare static readonly include_in_interface$: sys_include_in_interface
    declare static readonly sites$: attr_list_wrapper<typeof md_site>
    declare static readonly single_field$: boolean
    declare static readonly presentation_template$: PresentationTemplate$ | null
    declare static readonly main_object_form$?: Md_form

    toString(): string {
        const template$ = (this.metadata_$ as unknown as Md_memory_object).presentation_template$
        return template$ ? presentationTemplateRepresentation$(this, template$) : super.toString()
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -51, description$: "Memory Object", icon$: __IS_DEV__ ? memory : undefined} as const satisfies SpecStatic<Md_memory_object>),
        staticFields$: () => ({
            include_in_interface$: {role: attr_memory, type: sys_include_in_interface},
            sites$: {role: attr_ref_list, type: md_site},
            single_field$: {role: attr_scalar, type: sys_bool},
            presentation_template$: {role: attr_unknown, type: null, description$: "Presentation Template"},
            main_object_form$: {role: attr_type, type: md_form, frozen$: true},
        } as const satisfies SpecStaticFields<Md_memory_object>),
    } as const satisfies MdModelClassSpec<Md_memory_object>)
}

/** Typed selection mapped to native Intl.DateTimeFormat component options. */
export class sys_horizontal_align extends sys_enum {
    declare static readonly auto$: sys_horizontal_align
    declare static readonly left$: sys_horizontal_align
    declare static readonly center$: sys_horizontal_align
    declare static readonly right$: sys_horizontal_align
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -20003, description$: "Horizontal align"} as const satisfies SpecStatic<typeof sys_horizontal_align>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, left$: {id$: 1, description$: "Left"}, center$: {id$: 2, description$: "Center"}, right$: {id$: 3, description$: "Right"}} as const satisfies SpecValues<typeof sys_horizontal_align>),
    } as const satisfies MdModelClassSpec<typeof sys_horizontal_align>)
}

export class sys_temporal_format_component extends sys_enum {
    declare static readonly auto$: sys_temporal_format_component
    declare static readonly omit$: sys_temporal_format_component
    declare static readonly numeric$: sys_temporal_format_component
    declare static readonly two_digit$: sys_temporal_format_component
    declare static readonly short$: sys_temporal_format_component
    declare static readonly long$: sys_temporal_format_component
    declare static readonly narrow$: sys_temporal_format_component
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -20001, description$: "Temporal Format Component"} as const satisfies SpecStatic<typeof sys_temporal_format_component>),
        values$: () => ({auto$: {id$: 0, description$: "Auto"}, omit$: {id$: 1, description$: "Omit"}, numeric$: {id$: 2, description$: "Numeric"}, two_digit$: {id$: 3, description$: "Two digits"}, short$: {id$: 4, description$: "Short"}, long$: {id$: 5, description$: "Long"}, narrow$: {id$: 6, description$: "Narrow"}} as const satisfies SpecValues<typeof sys_temporal_format_component>),
    } as const satisfies MdModelClassSpec<typeof sys_temporal_format_component>)
}

export class sys_temporal_format extends md_memory_object {
    static readonly adjust_value$ = mdNewTemporalFormat$
    declare locale$: string
    declare year$: sys_temporal_format_component
    declare month$: sys_temporal_format_component
    declare day$: sys_temporal_format_component
    declare hour$: sys_temporal_format_component
    declare minute$: sys_temporal_format_component
    declare second$: sys_temporal_format_component
    declare hour12$: boolean | null | undefined
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -20002, description$: "Temporal Format"} as const satisfies SpecStatic<typeof sys_temporal_format>),
        instanceFields$: () => ({
            locale$: {role: attr_scalar, type: sys_string, code$: 1},
            year$: {role: attr_memory, type: sys_temporal_format_component, code$: 2},
            month$: {role: attr_memory, type: sys_temporal_format_component, code$: 3},
            day$: {role: attr_memory, type: sys_temporal_format_component, code$: 4},
            hour$: {role: attr_memory, type: sys_temporal_format_component, code$: 5},
            minute$: {role: attr_memory, type: sys_temporal_format_component, code$: 6},
            second$: {role: attr_memory, type: sys_temporal_format_component, code$: 7},
            hour12$: {role: attr_scalar_ref_union, type: sys_bool_null, code$: 8},
        } as const satisfies SpecFields<typeof sys_temporal_format>),
    } as const satisfies MdModelClassSpec<typeof sys_temporal_format>)
}

export type Q_persistent_get_api_req = typeof q_persistent_get_api_req
export class q_persistent_get_api_req extends md_memory_object {
    declare object_ref$: Ref<md_persistent>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1402, description$: "Persistent Get API Request"} as const satisfies SpecStatic<Q_persistent_get_api_req>),
        instanceFields$: () => ({
            object_ref$: {role: attr_ref, type: md_persistent, code$: 1},
        } as const satisfies SpecFields<Q_persistent_get_api_req>),
    } as const satisfies MdModelClassSpec<Q_persistent_get_api_req>)
}

export type Q_persistent_get_api_res = typeof q_persistent_get_api_res
export class q_persistent_get_api_res extends md_memory_object {
    declare object_capabilities_$: unknown
    declare data$: Record<string, unknown>
    declare refs$: unknown[]

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1403, description$: "Persistent Get API Response"} as const satisfies SpecStatic<Q_persistent_get_api_res>),
        instanceFields$: () => ({
            data$: {role: attr_unknown, type: null, code$: 1},
            refs$: {role: attr_unknown, type: null, code$: 2},
            object_capabilities_$: {role: attr_unknown, type: null, code$: 4},
        } as const satisfies SpecFields<Q_persistent_get_api_res>),
    } as const satisfies MdModelClassSpec<Q_persistent_get_api_res>)
}

export type Q_persistent_save_api_req = typeof q_persistent_save_api_req
export class q_persistent_save_api_req extends md_memory_object {
    declare object_type$: Guid
    declare data$: Record<string, unknown>
    declare views$: Record<string, unknown>[]
    declare creation_key$: string | null
    declare characteristics$: PersistentCharacteristicWrite$["changes$"]
    declare params$?: unknown
    declare document_write_mode$?: string

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1404, description$: "Persistent Save API Request"} as const satisfies SpecStatic<Q_persistent_save_api_req>),
        instanceFields$: () => ({
            object_type$: {role: attr_unknown, type: null, code$: 1},
            data$: {role: attr_unknown, type: null, code$: 2},
            views$: {role: attr_unknown, type: null, code$: 3},
            creation_key$: {role: attr_unknown, type: null, code$: 4},
            characteristics$: {role: attr_unknown, type: null, code$: 5},
            params$: {role: attr_unknown, type: null, code$: 6},
            document_write_mode$: {role: attr_unknown, type: null, code$: 7},
        } as const satisfies SpecFields<Q_persistent_save_api_req>),
    } as const satisfies MdModelClassSpec<Q_persistent_save_api_req>)
}

export type Q_persistent_save_api_res = typeof q_persistent_save_api_res
export class q_persistent_save_api_res extends md_memory_object {
    declare object_capabilities_$: unknown
    declare data$: Record<string, unknown>
    declare views$: Record<string, unknown>[]
    declare characteristics$: unknown

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1405, description$: "Persistent Save API Response"} as const satisfies SpecStatic<Q_persistent_save_api_res>),
        instanceFields$: () => ({
            data$: {role: attr_unknown, type: null, code$: 1},
            views$: {role: attr_unknown, type: null, code$: 2},
            characteristics$: {role: attr_unknown, type: null, code$: 3},
            object_capabilities_$: {role: attr_unknown, type: null, code$: 4},
        } as const satisfies SpecFields<Q_persistent_save_api_res>),
    } as const satisfies MdModelClassSpec<Q_persistent_save_api_res>)
}

export class q_persistent_delete_api_req extends md_memory_object {
    declare object_ref$: Ref<md_persistent>
    declare expected_version$: number
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1406, description$: "Persistent Delete API Request"}),
        instanceFields$: () => ({
            object_ref$: {role: attr_ref, type: md_persistent, code$: 1},
            expected_version$: {role: attr_scalar, type: sys_integer, code$: 2},
        }),
    } as const satisfies MdModelClassSpec<typeof q_persistent_delete_api_req>)
}

export class q_persistent_delete_api_res extends md_memory_object {
    declare object_ref$: Ref<md_persistent>
    declare removed$: boolean
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -1407, description$: "Persistent Delete API Response"}),
        instanceFields$: () => ({
            object_ref$: {role: attr_ref, type: md_persistent, code$: 1},
            removed$: {role: attr_scalar, type: sys_bool, code$: 2},
        }),
    } as const satisfies MdModelClassSpec<typeof q_persistent_delete_api_res>)
}

export type Value_list_item_any = typeof value_list_item_any
export class value_list_item_any extends md_object {
    declare check$: boolean
    declare picture$: unknown
    declare presentation$: string
    declare value$: unknown

    static spec_$ = /* @__PURE__ */ registerType(this, {
        static$: () => ({to_string$: valueListItemRepresentation$} as const satisfies SpecStatic<Value_list_item_any>),
        staticFieldValues$: () => ({code$: -52, description$: "Value List Item"} as const satisfies SpecStatic<Value_list_item_any>),
        instanceFields$: () => ({
            check$: {role: attr_scalar, type: sys_bool, description$: "Check"},
            picture$: {role: attr_unknown, type: null, description$: "Picture"},
            presentation$: {role: attr_scalar, type: sys_string, description$: "Presentation"},
            value$: {role: attr_unknown, type: null, description$: "Value"}
        } as const satisfies SpecFields<Value_list_item_any>),
    } as const satisfies MdModelClassSpec<Value_list_item_any>)
}

/// ATTRIBUTE FIELD CLASSES ///

export type Attr_field = typeof attr_field
export class attr_field extends md_object {
    declare choice_parameters$: readonly ChoiceFixedInput$[]
    declare use_for$: sys_attribute_use
    declare choice_folders_and_items$: ui_enum_folders_and_items
    declare choice_parameter_links$: readonly ChoiceLinkInput$[]
    declare static readonly icon$: unknown
    declare static readonly attribute_form_$: any
    declare code$: number
    declare value_type$: Md_root | null
    declare name$: string
    declare description$: string
    declare main_field$: U<Sys_bool_null>
    declare included_in_representation$: U<Sys_bool_null>
    declare included_in_search_representation$: U<Sys_bool_null>
    declare indexing$: sys_field_indexing
    declare frozen$: U<Sys_bool_null>
    declare stored_data$: U<Sys_bool_null>
    declare required$: U<Sys_bool_null>
    declare info_register_kind$: sys_info_register_field_kind
    declare master$: U<Sys_bool_null>
    declare main_filter$: U<Sys_bool_null>
    declare deny_incomplete_values$: U<Sys_bool_null>
    declare single_field_prevent_children$: U<Sys_bool_null>
    declare default_value$?: U<Sys_any_scalar_ref_union> | Ref<md_persistent>

    declare readonly getDescriptor$: typeof attrFieldGetDescriptor

    valueToJSON$(value$: unknown, mode?: MdJsonMode, context$?: MdTsSourceContext$): unknown {
        return attrFieldToJSON$.call(this, value$, mode, context$)
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        instance$: () => ({getDescriptor$: attrFieldGetDescriptor} as const satisfies SpecFixedFields<Attr_field>),
        static$: () => ({to_string$: descriptionRepresentation$} as const satisfies SpecStatic<Attr_field>),
        staticFieldValues$: () => ({code$: -100, description$: __IS_DEV__ ? "Field" : "", icon$: __IS_DEV__ ? formTextbox : undefined} as const satisfies SpecStatic<Attr_field>),
        instanceFields$: () => ({
            choice_parameters$: {role: attr_unknown, type: null, description$: "Choice parameters"},
            use_for$: {role: attr_memory, type: sys_attribute_use, description$: "Use for"},
            choice_folders_and_items$: {role: attr_memory, type: ui_enum_folders_and_items, description$: "Choice of folders and items"},
            choice_parameter_links$: {role: attr_unknown, type: null, description$: "Choice parameter links"},
            code$: {role: attr_scalar, type: sys_integer},
            name$: {role: attr_scalar, type: sys_pg_name_dollar},
            value_type$: {role: attr_type, type: md_root},
            description$: {role: attr_scalar, type: sys_string100},
            main_field$: {role: attr_scalar_ref_union, type: sys_bool_null},
            included_in_representation$: {role: attr_scalar_ref_union, type: sys_bool_null},
            included_in_search_representation$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Reference search dependency"},
            indexing$: {role: attr_memory, type: sys_field_indexing, description$: "Indexing"},
            frozen$: {role: attr_scalar_ref_union, type: sys_bool_null},
            stored_data$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Stored data"},
            required$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Required"},
            info_register_kind$: {role: attr_memory, type: sys_info_register_field_kind, description$: "Register field kind"},
            main_filter$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Main filter"},
            master$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Master"},
            single_field_prevent_children$: {role: attr_scalar_ref_union, type: sys_bool_null},
            default_value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union, description$: "Default Value"},
            deny_incomplete_values$: {role: attr_scalar_ref_union, type: sys_bool_null, description$: "Deny empty dimension values"}
        } as const satisfies SpecFields<Attr_field>),
    } as const satisfies MdModelClassSpec<Attr_field>)
}

/** Applies only to standard instance fields. Custom fields with the same names stay optional. */
export function standardFieldRequiredByDefault$(owner$: Md_root, name$: string): boolean {
    if (owner$.prototype instanceof md_catalog) return name$ in {owner$: 1, description$: 1}
    if (owner$.prototype instanceof md_characteristic_type_plan) return name$ in {description$: 1}
    if (owner$.prototype instanceof md_document) return name$ in {date$: 1}
    return name$ in {period$: 1} && (owner$.prototype instanceof md_accounting_register || owner$.prototype instanceof md_info_register ||
        owner$.prototype instanceof md_independent_info_register || owner$.prototype instanceof md_accumulation_register ||
        owner$.prototype instanceof md_turnover_register)
}

/** A materialized object always exists. Require its data fields, not the container. */
export function supportsRequiredField$(field$: attr_field, owner$: Md_root): boolean {
    if (field$ instanceof attr_standard) {
        if (field$.name$ in {code$: 1}) return (owner$ as Md_catalog | Md_document | Md_characteristic_type_plan).auto_numbering$ === false
        return field$.name$ in {description$: 1, date$: 1, owner$: 1, parent$: 1, period$: 1}
    }
    return field$ instanceof attr_scalar || field$ instanceof attr_register_resource || field$ instanceof attr_ref ||
        field$ instanceof attr_ref_union || field$ instanceof attr_scalar_ref_union || field$ instanceof attr_memory_union ||
        field$ instanceof attr_collection
}

export function supportsDimensionCheck$(field$: attr_field, owner$: Md_root) {
    return !(field$ instanceof attr_standard) && field$.info_register_kind$ === sys_info_register_field_kind.dimension$ &&
        (owner$.prototype instanceof md_independent_info_register || owner$.prototype instanceof md_info_register ||
            owner$.prototype instanceof md_accumulation_register || owner$.prototype instanceof md_turnover_register)
}

export function validateDimensionCheck$(field$: attr_field, owner$: Md_root) {
    if (field$.deny_incomplete_values$ == null) return
    if (!supportsDimensionCheck$(field$, owner$) || typeof field$.deny_incomplete_values$ !== "boolean")
        throw new Error(`${owner$.name}.${field$.name$}: deny_incomplete_values$ requires a Boolean on an information or accumulation register dimension`)
}

export function validateRequiredField$(field$: attr_field, owner$: Md_root) {
    validateDimensionCheck$(field$, owner$)
    if (field$.required$ === true && !supportsRequiredField$(field$, owner$))
        throw new Error(`${owner$.name}.${field$.name$}: required$ needs a user-entered value or collection`)
}

export type Attr_standard = typeof attr_standard
export class attr_standard extends attr_field {
    declare filling_value$?: U<Sys_any_scalar_ref_union>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -101, description$: __IS_DEV__ ? "Standard Attribute" : "", icon$: __IS_DEV__ ? tagMultipleOutline : undefined} as const satisfies SpecStatic<Attr_standard>),
        instanceFields$: () => ({filling_value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union}} as const satisfies SpecFields<Attr_standard>),
    } as const satisfies MdModelClassSpec<Attr_standard>)
}

/** Descriptor identity wins over spelling for ordinary committed attributes. */
export function metadataFieldId$(field$: attr_field): number {
    const standardId$ = standardAttributeIds[field$.name$ as keyof typeof standardAttributeIds] as number | undefined
    const code$ = field$.code$
    if (standardId$ !== undefined && (field$ instanceof attr_standard || code$ === 0 || code$ === standardId$)) return standardId$
    if (!Number.isSafeInteger(code$) || code$ <= 0) throw new Error(`Field ${field$.name$} has no stable field id`)
    return code$
}

export type Attr_unknown = typeof attr_unknown
export class attr_unknown extends attr_field {
    declare value_type$: null
    static readonly attribute_form_$ = "unknown"

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -102, description$: __IS_DEV__ ? "Unknown Attribute" : "", icon$: __IS_DEV__ ? shapeOutline : undefined} as const satisfies SpecStatic<Attr_unknown>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: null}} as const satisfies SpecFields<Attr_unknown>),
    } as const satisfies MdModelClassSpec<Attr_unknown>)
}

export type Attr_event = typeof attr_event
export class attr_event extends attr_field {
    declare value_type$: null
    static readonly attribute_form_$ = "event"

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -123, description$: __IS_DEV__ ? "Event Attribute" : "", icon$: __IS_DEV__ ? shapeOutline : undefined} as const satisfies SpecStatic<Attr_event>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: null}} as const satisfies SpecFields<Attr_event>),
    } as const satisfies MdModelClassSpec<Attr_event>)
}

export type Attr_dynamic_view = typeof attr_dynamic_view
export class attr_dynamic_view extends attr_field {
    static readonly attribute_form_$ = null

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -124, description$: __IS_DEV__ ? "Dynamic View Attribute" : "", icon$: __IS_DEV__ ? tableSearch : undefined} as const satisfies SpecStatic<Attr_dynamic_view>),
        instanceFields$: () => ({value_type$: {role: attr_unknown, type: null, frozen$: true}} as const satisfies SpecFields<Attr_dynamic_view>),
    } as const satisfies MdModelClassSpec<Attr_dynamic_view>)
}

export type Attr_scalar = typeof attr_scalar
export class attr_scalar extends attr_field {
    declare value_type$: Md_scalars
    declare filling_value$?: U<Sys_any_scalar_ref_union>
    static readonly attribute_form_$: "scalar" = "scalar"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -103, description$: __IS_DEV__ ? "Scalar Attribute" : "", icon$: __IS_DEV__ ? variableBox : undefined} as const satisfies SpecStatic<Attr_scalar>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_scalars}, filling_value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union}} as const satisfies SpecFields<Attr_scalar>),
    } as const satisfies MdModelClassSpec<Attr_scalar>)
}

export type Attr_memory = typeof attr_memory
export class attr_memory extends attr_field {
    declare value_type$: Md_memory_object
    static readonly attribute_form_$: "object" = "object"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -104, description$: __IS_DEV__ ? "Memory Attribute" : "", icon$: __IS_DEV__ ? memory : undefined} as const satisfies SpecStatic<Attr_memory>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_memory_object}} as const satisfies SpecFields<Attr_memory>),
    } as const satisfies MdModelClassSpec<Attr_memory>)
}

export type Attr_persistent = typeof attr_persistent
export class attr_persistent extends attr_field {
    declare value_type$: Md_persistent
    static readonly attribute_form_$: "object" = "object"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -105, description$: __IS_DEV__ ? "Persistent Attribute" : "", icon$: __IS_DEV__ ? databaseOutline : undefined} as const satisfies SpecStatic<Attr_persistent>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_persistent}} as const satisfies SpecFields<Attr_persistent>),
    } as const satisfies MdModelClassSpec<Attr_persistent>)
}

export type Attr_ref = typeof attr_ref
export class attr_ref extends attr_field {
    declare value_type$: Md_persistent
    declare filling_value$?: U<Sys_any_scalar_ref_union>
    static readonly attribute_form_$: "ref" = "ref"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -106, description$: __IS_DEV__ ? "Reference Attribute" : "", icon$: __IS_DEV__ ? linkVariant : undefined} as const satisfies SpecStatic<Attr_ref>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_persistent}, filling_value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union}} as const satisfies SpecFields<Attr_ref>),
    } as const satisfies MdModelClassSpec<Attr_ref>)
}

export type Attr_type = typeof attr_type
export class attr_type extends attr_field {
    declare value_type$: Md_root
    static readonly attribute_form_$: "type" = "type"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -107, description$: __IS_DEV__ ? "Type Attribute" : "", icon$: __IS_DEV__ ? shapeOutline : undefined} as const satisfies SpecStatic<Attr_type>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_root}} as const satisfies SpecFields<Attr_type>),
    } as const satisfies MdModelClassSpec<Attr_type>)
}

export type Attr_data_path = typeof attr_data_path
export class attr_data_path extends attr_field {
    declare value_type$: Md_root
    static readonly attribute_form_$: "path" = "path"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -108, description$: __IS_DEV__ ? "Data Path Attribute" : "", icon$: __IS_DEV__ ? shapeOutline : undefined} as const satisfies SpecStatic<Attr_data_path>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_root}} as const satisfies SpecFields<Attr_data_path>),
    } as const satisfies MdModelClassSpec<Attr_data_path>)
}

export type Attr_union = typeof attr_union
export class attr_union extends attr_field {
    static readonly attribute_form_$: "union" = "union"

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -119, description$: __IS_DEV__ ? "Union Attribute" : "", icon$: __IS_DEV__ ? vectorUnion : undefined} as const satisfies SpecStatic<Attr_union>),
    } as const satisfies MdModelClassSpec<Attr_union>)
}

export type Attr_ref_union = typeof attr_ref_union
export class attr_ref_union extends attr_union {
    declare value_type$: Md_ref_union
    static readonly attribute_form_$: "union" = "union"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -109, description$: __IS_DEV__ ? "Reference Union Attribute" : "", icon$: __IS_DEV__ ? linkVariant : undefined} as const satisfies SpecStatic<Attr_ref_union>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_ref_union}} as const satisfies SpecFields<Attr_ref_union>),
    } as const satisfies MdModelClassSpec<Attr_ref_union>)
}

export type Attr_memory_union = typeof attr_memory_union
export class attr_memory_union extends attr_union {
    declare value_type$: Md_memory_union
    static readonly attribute_form_$: "union" = "union"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -110, description$: __IS_DEV__ ? "Memory Union Attribute" : "", icon$: __IS_DEV__ ? memory : undefined} as const satisfies SpecStatic<Attr_memory_union>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_memory_union}} as const satisfies SpecFields<Attr_memory_union>),
    } as const satisfies MdModelClassSpec<Attr_memory_union>)
}

export type Attr_scalar_ref_union = typeof attr_scalar_ref_union
export class attr_scalar_ref_union extends attr_union {
    declare value_type$: Md_scalar_ref_union
    static readonly attribute_form_$: "union" = "union"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -111, description$: __IS_DEV__ ? "Scalar/Reference Union Attribute" : "", icon$: __IS_DEV__ ? sourceMerge : undefined} as const satisfies SpecStatic<Attr_scalar_ref_union>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_scalar_ref_union}} as const satisfies SpecFields<Attr_scalar_ref_union>),
    } as const satisfies MdModelClassSpec<Attr_scalar_ref_union>)
}

export type Attr_collection = typeof attr_collection
export class attr_collection extends attr_field {
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -121, description$: __IS_DEV__ ? "Collection Attribute" : ""} as const satisfies SpecStatic<Attr_collection>),
    } as const satisfies MdModelClassSpec<Attr_collection>)
}

export type Attr_collection_list = typeof attr_collection_list
export class attr_collection_list extends attr_collection {
    declare static readonly value_role$: Attr_field
    static readonly attribute_form_$: "list" = "list"

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -122, description$: __IS_DEV__ ? "List Attribute" : ""} as const satisfies SpecStatic<Attr_collection_list>),
    } as const satisfies MdModelClassSpec<Attr_collection_list>)
}

export type Attr_type_list = typeof attr_type_list
export class attr_type_list extends attr_collection_list {
    static value_role$ = attr_type
    declare value_type$: Md_root

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -125, description$: __IS_DEV__ ? "Type List Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_type_list>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_root}} as const satisfies SpecFields<Attr_type_list>),
    } as const satisfies MdModelClassSpec<Attr_type_list>)
}

export type Attr_scalar_list = typeof attr_scalar_list
export class attr_scalar_list extends attr_collection_list {
    static value_role$ = attr_scalar
    declare value_type$: Md_scalars

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -112, description$: __IS_DEV__ ? "Scalar List Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_scalar_list>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_scalars}} as const satisfies SpecFields<Attr_scalar_list>),
    } as const satisfies MdModelClassSpec<Attr_scalar_list>)
}


export type Attr_table = typeof attr_table
export class attr_table extends attr_collection {
    declare value_type$: Md_memory_object | Md_independent_info_register
    static readonly attribute_form_$: "table" = "table"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -113, description$: __IS_DEV__ ? "Table Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_table>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_root}} as const satisfies SpecFields<Attr_table>),
    } as const satisfies MdModelClassSpec<Attr_table>)
}

export type Attr_ref_list = typeof attr_ref_list
export class attr_ref_list extends attr_collection_list {
    static value_role$ = attr_ref
    declare value_type$: Md_persistent


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -114, description$: __IS_DEV__ ? "Reference List Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_ref_list>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_persistent}} as const satisfies SpecFields<Attr_ref_list>),
    } as const satisfies MdModelClassSpec<Attr_ref_list>)
}

export type Attr_ref_union_list = typeof attr_ref_union_list
export class attr_ref_union_list extends attr_collection_list {
    static value_role$ = attr_ref_union
    declare value_type$: Md_ref_union


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -115, description$: __IS_DEV__ ? "Reference Union List Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_ref_union_list>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_ref_union}} as const satisfies SpecFields<Attr_ref_union_list>),
    } as const satisfies MdModelClassSpec<Attr_ref_union_list>)
}

export type Attr_memory_union_list = typeof attr_memory_union_list
export class attr_memory_union_list extends attr_collection_list {
    static value_role$ = attr_memory_union
    declare value_type$: Md_memory_union


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -116, description$: __IS_DEV__ ? "Memory Union List Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_memory_union_list>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_memory_union}} as const satisfies SpecFields<Attr_memory_union_list>),
    } as const satisfies MdModelClassSpec<Attr_memory_union_list>)
}

export class sys_event_log_level extends sys_enum {
    declare static readonly unknown$: sys_event_log_level
    declare static readonly error$: sys_event_log_level
    declare static readonly warning$: sys_event_log_level
    declare static readonly information$: sys_event_log_level
    declare static readonly note$: sys_event_log_level
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2001, description$: "Event Log Level"}),
        values$: () => ({unknown$: {id$: 0, description$: "Unknown"}, error$: {id$: 1, description$: "Error"}, warning$: {id$: 2, description$: "Warning"}, information$: {id$: 3, description$: "Information"}, note$: {id$: 4, description$: "Note"}}),
    } as const satisfies MdModelClassSpec<typeof sys_event_log_level>)
}

export class sys_event_log_transaction_status extends sys_enum {
    declare static readonly unknown$: sys_event_log_transaction_status
    declare static readonly unfinished$: sys_event_log_transaction_status
    declare static readonly committed$: sys_event_log_transaction_status
    declare static readonly rolled_back$: sys_event_log_transaction_status
    declare static readonly not_applicable$: sys_event_log_transaction_status
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2002, description$: "Event Log Transaction Status"}),
        values$: () => ({unknown$: {id$: 0, description$: "Unknown"}, unfinished$: {id$: 1, description$: "Unfinished"}, committed$: {id$: 2, description$: "Committed"}, rolled_back$: {id$: 3, description$: "Rolled back"}, not_applicable$: {id$: 4, description$: "Not applicable"}}),
    } as const satisfies MdModelClassSpec<typeof sys_event_log_transaction_status>)
}

export class sys_event_log_transaction_mode extends sys_enum {
    declare static readonly unknown$: sys_event_log_transaction_mode
    declare static readonly independent$: sys_event_log_transaction_mode
    declare static readonly transactional$: sys_event_log_transaction_mode
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2003, description$: "Event Log Transaction Mode"}),
        values$: () => ({unknown$: {id$: 0, description$: "Unknown"}, independent$: {id$: 1, description$: "Independent"}, transactional$: {id$: 2, description$: "Transactional"}}),
    } as const satisfies MdModelClassSpec<typeof sys_event_log_transaction_mode>)
}

export class sys_event_log_event extends sys_enum {
    declare readonly wire_name$: string
    declare static readonly unknown$: sys_event_log_event
    declare static readonly session_authentication$: sys_event_log_event
    declare static readonly session_authentication_error$: sys_event_log_event
    declare static readonly session_start$: sys_event_log_event
    declare static readonly data_new$: sys_event_log_event
    declare static readonly data_update$: sys_event_log_event
    declare static readonly data_delete$: sys_event_log_event
    declare static readonly access$: sys_event_log_event
    declare static readonly access_denied$: sys_event_log_event
    declare static readonly perform_error$: sys_event_log_event
    declare static readonly db_config_update$: sys_event_log_event
    declare static readonly db_config_update_error$: sys_event_log_event
    declare static readonly session_logout$: sys_event_log_event
    declare static readonly user_substitution_allowed$: sys_event_log_event
    declare static readonly user_substitution_denied$: sys_event_log_event
    declare static readonly disclosure_opened$: sys_event_log_event
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2004, description$: "Event Log Event"}),
        instanceFields$: () => ({wire_name$: {role: attr_scalar, type: sys_string, code$: 1}}),
        values$: () => ({
            unknown$: {id$: 0, description$: "Unknown", wire_name$: ""},
            session_authentication$: {id$: 1, description$: "Session. Authentication", wire_name$: "_$Session$_.Authentication"},
            session_authentication_error$: {id$: 2, description$: "Session. Authentication error", wire_name$: "_$Session$_.AuthenticationError"},
            session_start$: {id$: 3, description$: "Session. Start", wire_name$: "_$Session$_.Start"},
            data_new$: {id$: 4, description$: "Data. Add", wire_name$: "_$Data$_.New"},
            data_update$: {id$: 5, description$: "Data. Change", wire_name$: "_$Data$_.Update"},
            data_delete$: {id$: 14, description$: "Data. Delete", wire_name$: "_$Data$_.Delete"},
            access$: {id$: 6, description$: "Access. Access", wire_name$: "_$Access$_.Access"},
            access_denied$: {id$: 7, description$: "Access. Access denied", wire_name$: "_$Access$_.AccessDenied"},
            perform_error$: {id$: 8, description$: "Execution error", wire_name$: "_$PerformError$_"},
            db_config_update$: {id$: 9, description$: "Infobase. Database configuration update", wire_name$: "_$InfoBase$_.DBConfigUpdate"},
            db_config_update_error$: {id$: 10, description$: "Infobase. Database configuration update error", wire_name$: "_$InfoBase$_.DBConfigUpdateError"},
            session_logout$: {id$: 11, description$: "Session. Logout", wire_name$: "R1.Session.Logout"},
            user_substitution_allowed$: {id$: 12, description$: "User substitution. Allowed", wire_name$: "R1.UserSubstitution.Allowed"},
            user_substitution_denied$: {id$: 13, description$: "User substitution. Denied", wire_name$: "R1.UserSubstitution.Denied"},
            disclosure_opened$: {id$: 15, description$: "UI. Disclosure opened", wire_name$: "R1.UI.DisclosureOpened"},
        }),
    } as const satisfies MdModelClassSpec<typeof sys_event_log_event>)
}

export class sys_event_log_object extends md_ref_union {
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2005, description$: "Event Log Object"}),
        types$: () => ([md_persistent]),
    } as const satisfies MdModelClassSpec<typeof sys_event_log_object>)
}

/** Persistent identity of a row in the platform-owned a_event_log table, not an editable catalog. */
export class sys_event_log_entry extends md_catalog {
    declare occurred_at$: string
    declare level$: sys_event_log_level
    declare event$: sys_event_log_event
    declare transaction_mode$: sys_event_log_transaction_mode
    declare transaction_status$: sys_event_log_transaction_status
    declare transaction_id$: string
    declare real_user_ref$: Ref<md_persistent>
    declare current_user_ref$: Ref<md_persistent>
    declare object$: Ref<md_persistent>
    declare real_user_presentation$: string
    declare current_user_presentation$: string
    declare data_presentation$: string
    declare data_presentation_before$: string
    declare comment$: string
    declare request_id$: string
    declare session_id$: string
    declare application$: string
    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2000, description$: "Event Log"}),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string, description$: "Event"},
            occurred_at$: {role: attr_scalar, type: sys_timestamp, code$: 1, description$: "Date, time"},
            level$: {role: attr_memory, type: sys_event_log_level, code$: 2, description$: "Level"},
            event$: {role: attr_memory, type: sys_event_log_event, code$: 3, description$: "Event"},
            transaction_mode$: {role: attr_memory, type: sys_event_log_transaction_mode, code$: 4, description$: "Transaction mode"},
            transaction_status$: {role: attr_memory, type: sys_event_log_transaction_status, code$: 5, description$: "Transaction status"},
            transaction_id$: {role: attr_scalar, type: sys_string, code$: 6, description$: "Transaction"},
            real_user_ref$: {role: attr_ref_union, type: sys_event_log_object, code$: 7, description$: "Real user"},
            current_user_ref$: {role: attr_ref_union, type: sys_event_log_object, code$: 8, description$: "User"},
            object$: {role: attr_ref_union, type: sys_event_log_object, code$: 9, description$: "Data"},
            real_user_presentation$: {role: attr_scalar, type: sys_string, code$: 10},
            current_user_presentation$: {role: attr_scalar, type: sys_string, code$: 11},
            data_presentation$: {role: attr_scalar, type: sys_string, code$: 12, description$: "Data presentation"},
            comment$: {role: attr_scalar, type: sys_string, code$: 13, description$: "Comment"},
            request_id$: {role: attr_scalar, type: sys_string, code$: 14},
            session_id$: {role: attr_scalar, type: sys_string, code$: 15, description$: "Session"},
            application$: {role: attr_scalar, type: sys_string, code$: 16, description$: "Application"},
            data_presentation_before$: {role: attr_scalar, type: sys_string, code$: 17, description$: "Data before"},
        }),
    } as const satisfies MdModelClassSpec<typeof sys_event_log_entry>)
}

export type Attr_scalar_ref_union_list = typeof attr_scalar_ref_union_list
export class attr_scalar_ref_union_list extends attr_collection_list {
    static value_role$ = attr_scalar_ref_union
    declare value_type$: Md_scalar_ref_union


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -117, description$: __IS_DEV__ ? "Scalar/Reference Union List Attribute" : "", icon$: __IS_DEV__ ? formatListBulleted : undefined} as const satisfies SpecStatic<Attr_scalar_ref_union_list>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_scalar_ref_union}} as const satisfies SpecFields<Attr_scalar_ref_union_list>),
    } as const satisfies MdModelClassSpec<Attr_scalar_ref_union_list>)
}

export type Attr_tree = typeof attr_tree
export class attr_tree extends attr_collection {
    declare value_type$: Md_memory_object
    static readonly attribute_form_$: "tree" = "tree"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -118, description$: __IS_DEV__ ? "Tree Attribute" : "", icon$: __IS_DEV__ ? fileTreeOutline : undefined} as const satisfies SpecStatic<Attr_tree>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_memory_object}} as const satisfies SpecFields<Attr_tree>),
    } as const satisfies MdModelClassSpec<Attr_tree>)
}

export type Attr_register_resource = typeof attr_register_resource
export class attr_register_resource extends attr_field {
    declare value_type$: Md_number
    static readonly attribute_form_$: "scalar" = "scalar"


    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -120, description$: __IS_DEV__ ? "Register Resource Attribute" : "", icon$: __IS_DEV__ ? numeric : undefined} as const satisfies SpecStatic<Attr_register_resource>),
        instanceFields$: () => ({value_type$: {role: attr_type, type: md_number}} as const satisfies SpecFields<Attr_register_resource>),
    } as const satisfies MdModelClassSpec<Attr_register_resource>)
}

/** The concrete document family is checked against the published register source. */
export type Sys_register_recorder_ref = typeof sys_register_recorder_ref
export class sys_register_recorder_ref extends md_ref_union {
    static readonly folder_$ = "sys/registers"
    declare static types$: Md_document

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2100, description$: "Register Recorder Reference"} as const satisfies SpecStatic<Sys_register_recorder_ref>),
        types$: () => ([md_document] as const satisfies SpecTypes<Sys_register_recorder_ref>),
    } as const satisfies MdModelClassSpec<Sys_register_recorder_ref>)
}

export type Sys_any_document_ref = typeof sys_any_document_ref
export class sys_any_document_ref extends md_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: Md_document

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2105, description$: "Any Document Reference"} as const satisfies SpecStatic<Sys_any_document_ref>),
        types$: () => ([md_document] as const satisfies SpecTypes<Sys_any_document_ref>),
    } as const satisfies MdModelClassSpec<Sys_any_document_ref>)
}

export type Sys_any_catalog_ref = typeof sys_any_catalog_ref
export class sys_any_catalog_ref extends md_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: Md_catalog

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2106, description$: "Any Catalog Reference"} as const satisfies SpecStatic<Sys_any_catalog_ref>),
        types$: () => ([md_catalog] as const satisfies SpecTypes<Sys_any_catalog_ref>),
    } as const satisfies MdModelClassSpec<Sys_any_catalog_ref>)
}

export type Sys_any_enum_ref = typeof sys_any_enum_ref
export class sys_any_enum_ref extends md_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: Md_enum

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2107, description$: "Any Enumeration Reference"} as const satisfies SpecStatic<Sys_any_enum_ref>),
        types$: () => ([md_enum] as const satisfies SpecTypes<Sys_any_enum_ref>),
    } as const satisfies MdModelClassSpec<Sys_any_enum_ref>)
}

export type Sys_any_ref = typeof sys_any_ref
export class sys_any_ref extends md_ref_union {
    static readonly folder_$ = "sys"
    declare static types$: Md_persistent

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2108, description$: "Any Reference"} as const satisfies SpecStatic<Sys_any_ref>),
        types$: () => ([md_persistent] as const satisfies SpecTypes<Sys_any_ref>),
    } as const satisfies MdModelClassSpec<Sys_any_ref>)
}

/** A saved characteristic path can refer only to a concrete plan's definition. */
export type Sys_characteristic_definition_ref = typeof sys_characteristic_definition_ref
export class sys_characteristic_definition_ref extends md_ref_union {
    static readonly folder_$ = "sys/skd/settings/common"
    declare static types$: Md_characteristic_type_plan

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({
            code$: -2103, description$: "Characteristic Definition Reference",
        } as const satisfies SpecStatic<Sys_characteristic_definition_ref>),
        types$: () => ([md_characteristic_type_plan] as const satisfies SpecTypes<Sys_characteristic_definition_ref>),
    } as const satisfies MdModelClassSpec<Sys_characteristic_definition_ref>)
}

/** Typed value occurrence owned by a single standard object form. */
export class sys_ui_characteristic_value_draft extends md_memory_object {
    declare definition$: RU<typeof sys_characteristic_definition_ref>
    declare choices_type$: Md_catalog | null
    declare value$: U<typeof sys_any_scalar_ref_union>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2104, description$: "Characteristic Value Draft"} as const satisfies SpecStatic<typeof sys_ui_characteristic_value_draft>),
        instanceFields$: () => ({
            definition$: {role: attr_ref_union, type: sys_characteristic_definition_ref},
            choices_type$: {role: attr_type, type: md_catalog},
            value$: {role: attr_scalar_ref_union, type: sys_any_scalar_ref_union},
        } as const satisfies SpecFields<typeof sys_ui_characteristic_value_draft>),
    } as const satisfies MdModelClassSpec<typeof sys_ui_characteristic_value_draft>)
}

export type Sys_register_document_position = typeof sys_register_document_position
export class sys_register_document_position extends md_memory_object {
    static readonly folder_$ = "sys/registers"
    declare period$: Date
    declare recorder$: RU<Sys_register_recorder_ref>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2101, description$: "Register Document Position"} as const satisfies SpecStatic<Sys_register_document_position>),
        instanceFields$: () => ({
            period$: {role: attr_scalar, type: sys_timestamp, code$: 1},
            recorder$: {role: attr_ref_union, type: sys_register_recorder_ref, code$: 2},
        } as const satisfies SpecFields<Sys_register_document_position>),
    } as const satisfies MdModelClassSpec<Sys_register_document_position>)
}

export type Sys_register_boundary = typeof sys_register_boundary
export class sys_register_boundary extends md_memory_object {
    static readonly folder_$ = "sys/registers"
    declare period$: Date
    declare recorder$: RU<Sys_register_recorder_ref> | null
    declare inclusive$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2102, description$: "Register Boundary"} as const satisfies SpecStatic<Sys_register_boundary>),
        instanceFields$: () => ({
            period$: {role: attr_scalar, type: sys_timestamp, code$: 1},
            recorder$: {role: attr_ref_union, type: sys_register_recorder_ref, code$: 2},
            inclusive$: {role: attr_scalar, type: sys_bool, code$: 3},
        } as const satisfies SpecFields<Sys_register_boundary>),
    } as const satisfies MdModelClassSpec<Sys_register_boundary>)
}

export type Sys_accounting_position = typeof sys_accounting_position
export class sys_accounting_position extends md_memory_object {
    static readonly folder_$ = "sys/registers"
    declare period$: Date
    declare period_adjustment$: number
    declare recorder$: RU<Sys_register_recorder_ref>

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2109, description$: "Accounting Position"} as const satisfies SpecStatic<Sys_accounting_position>),
        instanceFields$: () => ({
            period$: {role: attr_scalar, type: sys_timestamp, code$: 1},
            period_adjustment$: {role: attr_scalar, type: sys_integer, code$: 2},
            recorder$: {role: attr_ref_union, type: sys_register_recorder_ref, code$: 3},
        } as const satisfies SpecFields<Sys_accounting_position>),
    } as const satisfies MdModelClassSpec<Sys_accounting_position>)
}

export type Sys_accounting_boundary = typeof sys_accounting_boundary
export class sys_accounting_boundary extends md_memory_object {
    static readonly folder_$ = "sys/registers"
    declare period$: Date
    declare period_adjustment$: number
    declare recorder$: RU<Sys_register_recorder_ref> | null
    declare inclusive$: boolean

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2112, description$: "Accounting Boundary"} as const satisfies SpecStatic<Sys_accounting_boundary>),
        instanceFields$: () => ({
            period$: {role: attr_scalar, type: sys_timestamp, code$: 1},
            period_adjustment$: {role: attr_scalar, type: sys_integer, code$: 2},
            recorder$: {role: attr_ref_union, type: sys_register_recorder_ref, code$: 3},
            inclusive$: {role: attr_scalar, type: sys_bool, code$: 4},
        } as const satisfies SpecFields<Sys_accounting_boundary>),
    } as const satisfies MdModelClassSpec<Sys_accounting_boundary>)
}
