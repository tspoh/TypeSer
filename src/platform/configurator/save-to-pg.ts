import {exchangeOperation$, validateExchangePlan$} from "src/platform/metadata/exchange-plan"
import {compileReportForPublication$, normalizeReportSchema$} from "src/platform/skd/schema-compiler"
import {expandReferenceMembers$, isReferenceFamilyBase$} from "src/platform/metadata/reference-family";
import {documentPeriodName$, numberingCodeType$, validateDocumentNumerator$, validateNumerator$} from "src/platform/configurator/document-numbering";
import {folderCatalog$} from "src/platform/metadata/hierarchy"
import {sys_attribute_use, validateDimensionCheck$} from "src/platform/metadata/metadata"
import {md_api_service, md_api_operation, md_api_resource} from "src/platform/metadata/api-service";
import {postgresTriggerSource$, apiOperationAnnotations$, apiOperationUiResource$} from "src/platform/configurator/api-settings";
import {fieldIndexingMode$} from "src/platform/configurator/field-indexing";
import {publicationSourceResult$} from "src/platform/configurator/publication-source-result";
import {configurationCommands$, commandSiteDependencies$, validateCommand$} from "src/platform/metadata/configuration-commands";
import {configurationSiteValues$, isConfigurationApplicationUser$, validateMainFormSites$} from "src/platform/configurator/site-policy";
import {
    attr_collection,
    attr_collection_list,
    attr_data_path,
    attr_dynamic_view,
    attr_event,
    type Attr_field,
    attr_field,
    attr_memory,
    attr_memory_union,
    attr_persistent,
    attr_ref,
    attr_register_resource,
    attr_ref_list,
    attr_ref_union,
    attr_ref_union_list,
    attr_scalar,
    attr_scalar_list,
    attr_scalar_ref_union,
    attr_scalar_ref_union_list,
    attr_standard,
    attr_table,
    attr_tree,
    attr_type,
    attr_type_list,
    attr_unknown,
    md_accounting_register,
    md_accumulation_register,
    md_blob,
    isSharedScalar$,
    md_boolean,
    md_catalog,
    md_characteristic_type_plan,
    md_union,
    md_chart_of_accounts,
    md_exchange_plan,
    md_command,
    md_command_group, md_document_numerator, md_template, md_style,
    md_document,
    md_enum,
    md_form,
    md_info_register,
    md_independent_info_register,
    sys_info_register_field_kind,
    sys_info_register_periodicity,
    md_memory_object,
    type Md_memory_object,
    md_memory_union,
    md_number,
    md_object,
    md_persistent,
    md_ref_union,
    type Md_root,
    md_root,
    md_scalar_ref_union,
    md_settings,
    md_site,
    md_string,
    md_subsystem,
    md_temporal,
    md_trigger,
    md_turnover_register,
    sys_bool,
    sys_any_ref,
    sys_any_type_id,
    sys_data_time,
    sys_integer,
    sys_uuid,
    sys_enum,
    sys_number,
    sys_number_mode,
    sys_codes_series,
    sys_pg_name_dollar,
    sys_multi_line_text,
    sys_mime_type,
    sys_string,
    sys_string100,
    sys_event_log_entry,
    sys_event_log_object,
    sys_temporal_kind,
    sys_trigger_type,
    sys_register_boundary,
    sys_register_document_position,
    sys_accounting_boundary,
    sys_accounting_position,
    sys_timestamp,
} from "src/platform/metadata/metadata";
import type {MdJsonInstance} from "src/platform/types/types";
import {md_dynamic_view, q_dynamic_list_key_type, q_dynamic_query_language, q_register_virtual_operation} from "src/platform/query/dynamic-view";
import {md_report} from "src/platform/query/report-metadata";
import {q_filter, q_parameter_use, q_register_turnover_periodicity} from "src/platform/query/query-metadata";
import {STORE_PATH, standardAttributeIds} from "src/platform/core/constants";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {effectiveNumberQualifiers$} from "src/platform/metadata/impl-metadata";
import {parseNumberFormat$, temporalFormat$} from "src/platform/core/format";
import {effectivePresentationTemplate$, isRepresentationField$} from "src/platform/runtime/reference-presentation-policy";
import {isRef$, persistentGuid$, refTarget$} from "src/platform/runtime/impl-ref";
import {characteristicNumberBounds$, characteristicTypeChoices$, isCharacteristicTypeField$, rowCollectionToJSON$} from "src/platform/metadata/impl-attr";
import {console_log, fetchPost} from "src/platform/auth/pre-helpers";
import {assertMetadataGuidType$, compactPredefinedRef$, metadataTypeHex$, predefinedGuid$} from "src/platform/core/guid";
import {metadataClassSourceName$} from "src/platform/configurator/class-source";
import {assertDynamicViewSettings$, qFieldPathIds$} from "src/platform/query/dynamic-view-settings-context";
import {validateConfigurationSave$, validateRepresentationFields$, validateRequiredStandardFields$, validateSystemFieldCodes$} from "src/platform/configurator/save-validation";
import {accountingRegisterBinding$, validateChartOfAccounts$} from "src/platform/metadata/accounting-register";
import {validateIndependentInfoRegister$} from "src/platform/metadata/independent-info-register";
import {validateRecorderRegister$} from "src/platform/metadata/recorder-register";
import {postingBindings$} from "src/platform/configurator/posting-registers"
import {documentRecordModes$} from "src/platform/metadata/document-records"
import {isRegisterMetadata$, triggerKind$, triggerManagedSql$, triggerProcedureName$, triggerRegisterContext$, triggerRlsOperation$, triggerSqlFileName$} from "src/platform/configurator/trigger-source";
import {validateApiServices$} from "src/platform/metadata/api-contract";
import {apiMemoryObjectContract$, siteHttpContract$} from "src/platform/configurator/api-source";
import {compileRegisterBaseFunctions$, compileRegisterQuery$, compileTurnoverSource$, type AccountingQueryMeta$, type RegisterQueryFunction$,
    type RegisterQueryType$} from "src/platform/configurator/register-query-compiler";
import {
    saveDynamicViewInitializersToTs$,
    type DynamicViewInitializerSourceUpdate$,
} from "src/platform/configurator/save-to-ts";

type PostgresTypeStorage$ = "d" | "f" | "u" | "s" | "c" | "r" | "t"
type PostgresTypeId$ = string
type PostgresMetadataSuperName$ =
    "md_boolean" | "md_number" | "md_string" | "md_temporal" | "md_blob" | "md_shared_scalar" |
    "md_ref_union" | "md_scalar_ref_union" | "md_memory_object" |
    "md_site" | "md_catalog" | "md_document" | "md_enum" |
    "md_characteristic_type_plan" | "md_exchange_plan" | "md_chart_of_accounts" | "md_settings" |
    "md_info_register" | "md_independent_info_register" | "md_accumulation_register" | "md_turnover_register" | "md_accounting_register"
type PostgresAttributeKind$ = "s" | "a" | "e" | "t" | "d" | "i" | "r" | "q"
type PostgresProjectionPolicy$ = "physical" | "logical-only" | "unsupported"

type PostgresAttributePayload$ = {
    readonly typ: PostgresAttributeKind$
    readonly id: string | number
    readonly new_name: string
    readonly new_type: PostgresTypeId$
    readonly included_in_representation?: boolean | null
    readonly included_in_search_representation?: boolean | null
    readonly use_for?: "for_item" | "for_folder" | "for_folder_and_item"
    readonly is_master?: boolean
    readonly deny_incomplete_values?: boolean
    readonly exchange?: ReturnType<typeof exchangeFieldSpec$>
    readonly indexing?: ReturnType<typeof fieldIndexingMode$>
}

type PostgresPredefinedValuePayload$ = {
    readonly name: string
    readonly ref: string
    readonly fields: Readonly<Record<string, unknown>>
}

type PostgresPresentationFormat$ =
    {readonly kind: "string"} |
    {readonly kind: "boolean", readonly true_text: string, readonly false_text: string} |
    {readonly kind: "number", readonly precision: number, readonly group: string, readonly decimal: string, readonly zero?: string} |
    {readonly kind: "temporal", readonly temporal_kind: string, readonly iso?: 1, readonly hour_cycle?: string,
        readonly parts: readonly ({readonly literal: string} | {readonly component: string, readonly style?: string, readonly names?: readonly string[]})[]}

type PostgresPresentationPart$ = {
    readonly field_id: string | number
    readonly prefix: string
    readonly suffix: string
    readonly optional?: 1
    readonly system?: 1
    readonly format: PostgresPresentationFormat$
}

type PostgresTypePayload$ = {
    readonly t_typ: PostgresTypeStorage$
    readonly typ: PostgresMetadataSuperName$
    readonly id: PostgresTypeId$
    readonly new_name: string
    readonly sites: readonly string[]
    readonly before_write: readonly string[]
    readonly on_write: readonly string[]
    readonly before_delete: readonly string[]
    readonly on_delete: readonly string[]
    readonly numbering_series_id?: string
    readonly posting_registers?: readonly string[]
    readonly auto_numbering?: boolean
    readonly check_unique?: boolean
    readonly numbering_scope?: string
    readonly register_periodicity?: "nonperiodic" | "second" | "day" | "month" | "quarter" | "year" | "recorder_position"
    readonly presentation_template?: readonly PostgresPresentationPart$[]
    readonly node_default_presentation?: true
    readonly reference_type_ids?: readonly string[]
    readonly reference_family?: boolean
    readonly attributes: readonly PostgresAttributePayload$[]
    readonly predefined_values: readonly PostgresPredefinedValuePayload$[]
    readonly new_base?: string
    readonly new_checks: readonly string[]
}

type PostgresTriggerPayload$ = {
    readonly file_name: string
    readonly sql: string
}

type PostgresDynamicQueryViewPayload$ = {
    readonly ref: string
    readonly view_name: string
    readonly main_type_id: PostgresTypeId$ | null
    readonly query_text: string
    readonly register_functions?: readonly {readonly name: string, readonly signature: string,
        readonly sql: string, readonly sourceTypeId: string, readonly resultTypeId: string,
        readonly discriminatorName?: string, readonly accessQuery?: string}[]
    readonly auto_fill_available_fields: boolean
    readonly field_overrides: readonly {
        readonly name: string
        readonly title?: string
    }[]
}

type PostgresActiveDynamicViewPayload$ = {
    readonly ref: string
    readonly view_name: string
    readonly main_type_id: PostgresTypeId$ | null
    readonly custom_query: boolean
    readonly key_type: "field_value" | "row_key"
    readonly key_ordinals: readonly number[]
    readonly sites: readonly string[]
    readonly required_recorder: boolean
    readonly register_source_type_id: PostgresTypeId$ | null
    readonly register_result_type_id: PostgresTypeId$ | null
    readonly register_operation: "balance" | "balance_and_turnovers" | "turnovers" | "slice_last" | "slice_first" | null
    readonly parameter_schema: readonly {readonly name: string, readonly type_id: PostgresTypeId$, readonly required: boolean}[]
}

type PostgresDynamicQueryValueRolePayload$ = {
    readonly value_type_id: PostgresTypeId$
    readonly is_array: boolean
    readonly value_role_code: number
    readonly field_typ: "a" | "e" | "t" | "q"
}

type PostgresDynamicQueryFieldResponse$ = {
    readonly ordinal: number
    readonly name: string
    readonly type_oid: number
    readonly type_id: string
    readonly is_array: boolean
    readonly source_type_id?: string
    readonly source_field?: string
}

type PostgresDynamicQueryViewResponse$ = {
    readonly ref: string
    readonly view_name: string
    readonly fields: readonly PostgresDynamicQueryFieldResponse$[]
}

type PostgresDynamicViewSource$ = {
    readonly form$: Md_root
    readonly field$: attr_field
    readonly target$: md_dynamic_view
    readonly ref$: string
    readonly view_name$: string
}

type PostgresCustomTrigger$ = {
    readonly exchange$?: "export" | "import"
    readonly code$: number
    readonly procedureName$: string
    readonly predefinedName$: string
    readonly sites$: readonly string[]
    readonly inputTypeId$: string
    readonly inputTypeName$: string
    readonly outputTypeId$: string
    readonly outputTypeName$: string
    readonly httpInput$?: Readonly<Record<string, string>>
    readonly httpOutput$?: Readonly<Record<string, string>>
}

type DocumentRecordBinding$ = ReturnType<typeof documentRecordModes$> & {
    registers: string[]
    posting: string[]
    undo_posting: string[]
}

type PostgresTriggerProjection$ = {
    readonly documents$: Record<string, DocumentRecordBinding$>
    readonly procedures$: readonly PostgresTriggerPayload$[]
    readonly rlsPolicies$: readonly PostgresTriggerPayload$[]
    readonly unconditionalSelect$: ReadonlySet<string>
    readonly configurationSaved$: readonly PostgresTriggerPayload$[]
    readonly configurationPrePolicies$: readonly PostgresTriggerPayload$[]
    readonly onClientApplicationStart$: readonly {readonly procedureName$: string, readonly sites$: readonly string[]}[]
    readonly onUserRequest$: readonly {readonly procedureName$: string, readonly sites$: readonly string[]}[]
    readonly beforeView$: readonly {readonly procedureName$: string, readonly sites$: readonly string[]}[]
    readonly custom$: readonly PostgresCustomTrigger$[]
    readonly api$: readonly (PostgresCustomTrigger$ & {readonly contract$: Record<string, unknown>})[]
}

type PostgresConfigurationPayload$ = {
    readonly schema_name: string
    readonly exchange_application_types: readonly string[]
    readonly exchange_plan_bindings: readonly {
        plan_type_id: string, content: readonly {target_type_id: string, auto_record: string,
            dependency_order: number, key_kind: string, key_ids: readonly (string | number)[]}[]
    }[]
    readonly exchange_operations: readonly {id: number, procedure: string, operation: string, sites: readonly string[], input_id: string, output_id: string}[]
    readonly print_templates?: readonly {site: string, code: number, owner_code: number | null}[]
    readonly capability_commands?: readonly {site: string, code: number, modifies_data: boolean}[]
    readonly numerators: readonly {id: string, name: string, code_type: string, periodicity: string, check_unique: boolean}[]
    readonly types: readonly PostgresTypePayload$[]
    readonly sites: readonly {readonly desc: string, readonly id: number}[]
    readonly active_dynamic_views: readonly PostgresActiveDynamicViewPayload$[]
    readonly dynamic_views: readonly PostgresDynamicQueryViewPayload$[]
    readonly register_functions: readonly RegisterQueryFunction$[]
    readonly dynamic_query_value_roles: readonly PostgresDynamicQueryValueRolePayload$[]
    readonly triggers: readonly PostgresTriggerPayload$[]
    readonly rls_policies: readonly PostgresTriggerPayload$[]
    readonly configuration_saved: readonly PostgresTriggerPayload$[]
    readonly configuration_pre_policies: readonly PostgresTriggerPayload$[]
    readonly accounting_bindings?: {
        readonly coa: Readonly<Record<string, unknown>>
        readonly register: Readonly<Record<string, unknown>>
        readonly document?: Readonly<Record<string, DocumentRecordBinding$>>
    }
    readonly trigger_dispatch_sql: string
}

type PostgresSaveResponse$ = {
    readonly ok: 0 | 1
    readonly er?: string
    readonly msg?: readonly string[]
    readonly dynamic_views?: readonly PostgresDynamicQueryViewResponse$[]
    readonly synchronized_dynamic_views?: number
    readonly publication_outcome?: string
    readonly publication_evidence_id?: string
    readonly publication_run_id?: string
}

type MutablePostgresTypePayload$ = {
    t_typ: PostgresTypeStorage$
    typ: PostgresMetadataSuperName$
    id: PostgresTypeId$
    new_name: string
    sites: string[]
    before_write: string[]
    on_write: string[]
    before_delete: string[]
    on_delete: string[]
    numbering_series_id?: string
    posting_registers?: string[]
    auto_numbering?: boolean
    check_unique?: boolean
    numbering_scope?: string
    register_periodicity?: "nonperiodic" | "second" | "day" | "month" | "quarter" | "year" | "recorder_position"
    reference_type_ids?: string[]
    reference_family?: boolean
    attributes: PostgresAttributePayload$[]
    predefined_values: PostgresPredefinedValuePayload$[]
    new_base?: string
    new_checks: string[]
}

type PostgresPayloadContext$ = {
    readonly mainTypeByToken$: ReadonlyMap<Md_root, MutablePostgresTypePayload$>
    readonly rawTypeByToken$: ReadonlyMap<Md_root, MutablePostgresTypePayload$>
    readonly typeById$: ReadonlyMap<PostgresTypeId$, MutablePostgresTypePayload$>
    readonly treeRowTypes$: ReadonlySet<Md_root>
    readonly characteristicMasterFields$?: ReadonlySet<attr_field>
    readonly exchange$?: boolean
}

type PostgresConfigurationBuild$ = {
    readonly payload$: PostgresConfigurationPayload$
    readonly dynamicQueryValueRoleByKey$: ReadonlyMap<string, Attr_field>
    readonly registerQueryTypes$: readonly RegisterQueryType$[]
}

type PredefinedSqlValueResolver$ = (sql$: string, source$: string) => string

function directMetadataBase$(type$: Md_root): Md_root | undefined {
    if (isSharedScalar$(type$)) return type$
    const base$ = Object.getPrototypeOf(type$) as Md_root | null
    if (
        base$ === md_boolean ||
        base$ === md_blob ||
        base$ === md_number ||
        base$ === md_string ||
        base$ === md_temporal ||
        base$ === md_ref_union ||
        base$ === md_scalar_ref_union ||
        base$ === md_memory_object ||
        base$ === md_site ||
        base$ === md_catalog ||
        base$ === md_document ||
        base$ === md_enum ||
        base$ === md_characteristic_type_plan ||
        base$ === md_exchange_plan ||
        base$ === md_chart_of_accounts ||
        base$ === md_settings ||
        base$ === md_info_register ||
        base$ === md_independent_info_register ||
        base$ === md_accumulation_register ||
        base$ === md_turnover_register ||
        base$ === md_accounting_register
    ) return base$
}

function postgresProjectionPolicy$(type$: Md_root): PostgresProjectionPolicy$ {
    if (directMetadataBase$(type$)) return "physical"
    if (type$ === sys_multi_line_text || type$.prototype instanceof sys_enum) return "logical-only"
    const base$ = Object.getPrototypeOf(type$) as Md_root | null
    if (
        base$ === md_subsystem ||
        base$ === md_form ||
        type$.prototype instanceof md_api_service || type$.prototype instanceof md_api_resource || type$.prototype instanceof md_api_operation ||
        type$.prototype instanceof md_trigger ||
        base$ === md_command || base$ === md_command_group || base$ === md_document_numerator || base$ === md_template || base$ === md_style ||
        base$ === md_dynamic_view ||
        base$ === md_report ||
        base$ === md_memory_union
    ) return "logical-only"
    return "unsupported"
}

function metadataTypeName$(type$: Md_root) {
    const name$ = metadataClassSourceName$(type$)
    if (name$.startsWith("a_")) throw new Error(`Type ${name$} uses the reserved runtime prefix a_`)
    return name$
}

function assertPostgresIdentifier$(name$: string, source$: string) {
    if (!/^[a-z][a-z0-9_$]*$/.test(name$)) {
        throw new Error(`${source$} produces invalid PostgreSQL identifier ${JSON.stringify(name$)}`)
    }
    if (name$.length > 63) {
        throw new Error(`${source$} PostgreSQL identifier ${JSON.stringify(name$)} exceeds 63 bytes`)
    }
    return name$
}

export function assertPostgresSchemaIdentifier$(name$: string) {
    if (typeof name$ !== "string" || !/^[a-z][a-z0-9_]*$/.test(name$)) {
        throw new Error("Invalid PostgreSQL schema name: " + String(name$))
    }
    if (name$ === "app" || name$.startsWith("pg_") || name$ === "information_schema") {
        throw new Error(`Schema ${name$} cannot contain a configuration`)
    }
    if (name$.length > 63) {
        throw new Error(`Configuration PostgreSQL schema name ${JSON.stringify(name$)} exceeds 63 bytes`)
    }
    return name$
}

function assertPostgresRawIdentifier$(name$: string, source$: string) {
    if (!/^Raw_[a-z][a-z0-9_$]*$/.test(name$)) {
        throw new Error(`${source$} produces invalid internal PostgreSQL identifier ${JSON.stringify(name$)}`)
    }
    if (name$.length > 63) {
        throw new Error(`${source$} PostgreSQL identifier ${JSON.stringify(name$)} exceeds 63 bytes`)
    }
    return name$
}

function metadataCode$(type$: Md_root) {
    const code$ = Number(type$.code$)
    if (!Number.isInteger(code$) || !code$) {
        throw new Error(`${metadataTypeName$(type$)} has invalid PostgreSQL metadata code ${type$.code$}`)
    }
    return code$
}

function postgresTypeId$(type$: Md_root, prefix$: 0 | 1 | 2 | 3 | 4 | 5 | 6): PostgresTypeId$ {
    const sourceId$ = metadataTypeHex$(metadataCode$(type$))
    return prefix$ ? `${prefix$}${sourceId$}` : sourceId$
}

function physicalTypeId$(type$: Md_root) {
    return postgresTypeId$(type$, 1)
}

function internalTypeId$(type$: Md_root) {
    return postgresTypeId$(type$, 2)
}

function registerAuxiliaryTypeId$(type$: Md_root, kind$: "slice_first" | "slice_last" | "balance" | "turnover") {
    if (kind$ === "slice_first") return postgresTypeId$(type$, 3)
    if (kind$ === "slice_last") return postgresTypeId$(type$, 4)
    if (kind$ === "balance") return postgresTypeId$(type$, 5)
    return postgresTypeId$(type$, 6)
}

function rawCompositeName$(type$: Md_root) {
    return assertPostgresRawIdentifier$(`Raw_${metadataTypeName$(type$)}`, `${metadataTypeName$(type$)} single-field composite`)
}

function isSingleFieldMemoryObject$(type$: Md_root) {
    return Object.getPrototypeOf(type$) === md_memory_object && (type$ as typeof md_memory_object).single_field$
}

function referenceDomainId$(type$: Md_root) {
    return postgresTypeId$(type$, 0)
}

function unionReferenceDomainId$(type$: Md_root) {
    return internalTypeId$(type$)
}

function referenceDomainName$(type$: Md_root) {
    return assertPostgresIdentifier$(`${metadataTypeName$(type$)}$_ref`, `${metadataTypeName$(type$)} reference domain`)
}

function unionReferenceDomainName$(type$: Md_root) {
    return assertPostgresIdentifier$(`${metadataTypeName$(type$)}$r`, `${metadataTypeName$(type$)} union reference domain`)
}

function postgresMetadataSuperName$(type$: Md_root): PostgresMetadataSuperName$ {
    if (isSharedScalar$(type$)) return "md_shared_scalar"
    const base$ = directMetadataBase$(type$)
    if (base$ === md_boolean) return "md_boolean"
    if (base$ === md_blob) return "md_blob"
    if (base$ === md_number) return "md_number"
    if (base$ === md_string) return "md_string"
    if (base$ === md_temporal) return "md_temporal"
    if (base$ === md_ref_union) return "md_ref_union"
    if (base$ === md_scalar_ref_union) return "md_scalar_ref_union"
    if (base$ === md_memory_object) return "md_memory_object"
    if (base$ === md_site) return "md_site"
    if (base$ === md_catalog) return "md_catalog"
    if (base$ === md_document) return "md_document"
    if (base$ === md_enum) return "md_enum"
    if (base$ === md_characteristic_type_plan) return "md_characteristic_type_plan"
    if (base$ === md_exchange_plan) return "md_exchange_plan"
    if (base$ === md_chart_of_accounts) return "md_chart_of_accounts"
    if (base$ === md_settings) return "md_settings"
    if (base$ === md_info_register) return "md_info_register"
    if (base$ === md_independent_info_register) return "md_independent_info_register"
    if (base$ === md_accumulation_register) return "md_accumulation_register"
    if (base$ === md_turnover_register) return "md_turnover_register"
    if (base$ === md_accounting_register) return "md_accounting_register"
    throw new Error(`PostgreSQL metadata superclass is not defined for ${metadataTypeName$(type$)}`)
}

function postgresTypeStorage$(type$: Md_root): PostgresTypeStorage$ {
    if (isSharedScalar$(type$)) return "d"
    const base$ = directMetadataBase$(type$)
    if (base$ === md_blob) return "d"
    if (
        base$ === md_boolean ||
        base$ === md_number ||
        base$ === md_string ||
        base$ === md_temporal
    ) return "d"
    if (base$ === md_ref_union) return "u"
    if (
        base$ === md_catalog ||
        base$ === md_document ||
        base$ === md_enum ||
        base$ === md_site ||
        base$ === md_characteristic_type_plan ||
        base$ === md_exchange_plan ||
        base$ === md_chart_of_accounts ||
        base$ === md_settings ||
        base$ === md_info_register ||
        base$ === md_independent_info_register ||
        base$ === md_accumulation_register ||
        base$ === md_turnover_register ||
        base$ === md_accounting_register
    ) return "t"
    if (base$ === md_memory_object && isSingleFieldMemoryObject$(type$)) return "s"
    return "c"
}

function sqlStringLiteral$(value$: string) {
    return `'${value$.replace(/'/g, "''")}'`
}

function predefinedSqlValueResolver$(physicalTypes$: readonly MutablePostgresTypePayload$[]): PredefinedSqlValueResolver$ {
    const tableByName$ = new Map(physicalTypes$
        .filter(type$ => type$.t_typ === "t")
        .map(type$ => [type$.new_name, type$]))

    return (sql$, source$) => {
        const call$ = /\bpredefined_value_\$\s*\(\s*(?:'((?:''|[^'])*)'|"((?:""|[^"])*)")\s*\)/giu
        const result$ = sql$.replace(call$, (_match$, singleQuoted$: string | undefined, doubleQuoted$: string | undefined) => {
            const path$ = singleQuoted$ !== undefined
                ? singleQuoted$.replace(/''/g, "'")
                : (doubleQuoted$ ?? "").replace(/""/g, '"')
            const pathMatch$ = /^([a-z][a-z0-9_$]*)\.([a-z][a-z0-9_$]*)$/.exec(path$)
            if (!pathMatch$) {
                throw new Error(
                    `${source$} has invalid predefined_value_$ path ${JSON.stringify(path$)}; ` +
                    `expected table.predefined_value`,
                )
            }
            const tableName$ = pathMatch$[1]
            const valueName$ = pathMatch$[2].endsWith("$") ? pathMatch$[2] : `${pathMatch$[2]}$`
            const table$ = tableByName$.get(tableName$)
            if (!table$) throw new Error(`${source$} references unknown predefined-value table ${tableName$}`)
            const value$ = table$.predefined_values.find(candidate$ => candidate$.name === valueName$)
            if (!value$) {
                throw new Error(`${source$} references unknown predefined value ${tableName$}.${valueName$}`)
            }
            return `UUID ${sqlStringLiteral$(value$.ref)}`
        })
        if (/\bpredefined_value_\$\s*\(/iu.test(result$)) {
            throw new Error(
                `${source$} has malformed predefined_value_$ call; expected one quoted table.predefined_value argument`,
            )
        }
        return result$
    }
}

function numberSqlLiteral$(value$: unknown, source$: string) {
    const number$ = Number(value$)
    if (!Number.isFinite(number$)) throw new Error(`${source$} is not a finite number`)
    return String(number$)
}

function domainDefinition$(type$: Md_root, members$: readonly Md_root[]): {base$: string, checks$: string[]} {
    const base$ = directMetadataBase$(type$)
    if (base$ === md_blob) return {base$: "integer", checks$: ["check (VALUE >= 0)"]}
    if (base$ === md_boolean) return {base$: "bool", checks$: []}

    if (base$ === md_number) {
        if (type$ === sys_integer) return {base$: "integer", checks$: []}

        const numberType$ = type$ as typeof md_number
        const {digit_count$: digitCount$, precision$} = effectiveNumberQualifiers$(numberType$)
        const checks$ = new Set<string>()
        if (numberType$.mode$ === sys_number_mode.unsigned$) checks$.add("check (VALUE >= 0)")
        if (numberType$.min_value$ !== null && numberType$.min_value$ !== undefined) {
            checks$.add(`check (VALUE >= ${numberSqlLiteral$(numberType$.min_value$, `${metadataTypeName$(type$)}.min_value$`)})`)
        }
        if (numberType$.max_value$ !== null && numberType$.max_value$ !== undefined) {
            checks$.add(`check (VALUE <= ${numberSqlLiteral$(numberType$.max_value$, `${metadataTypeName$(type$)}.max_value$`)})`)
        }
        return {base$: `numeric(${digitCount$},${precision$})`, checks$: [...checks$]}
    }

    if (base$ === md_string) {
        if (type$ === sys_uuid) return {base$: "uuid", checks$: []}
        const stringType$ = type$ as typeof md_string
        const length$ = Math.abs(Number(stringType$.length$) || 0)
        const checks$: string[] = []
        if (stringType$.regexp$) checks$.push(`check (VALUE ~ ${sqlStringLiteral$(stringType$.regexp$)})`)
        return {base$: length$ ? `varchar(${length$})` : "text", checks$}
    }

    if (base$ === md_temporal) {
        const temporalType$ = type$ as typeof md_temporal
        const checks$ = ["check (VALUE >= timestamp '0001-01-01 00:00:00')"]
        if (temporalType$.mode$ === sys_temporal_kind.date$) {
            checks$.push("check (VALUE = date_trunc('day', VALUE))")
        } else if (temporalType$.mode$ === sys_temporal_kind.time$) {
            checks$.push("check (VALUE::date = date '0001-01-01' and VALUE = date_trunc('second', VALUE))")
        } else if (temporalType$.mode$ === sys_temporal_kind.month$) {
            checks$.push("check (VALUE = date_trunc('month', VALUE))")
        } else if (temporalType$.mode$ === sys_temporal_kind.quarter$) {
            checks$.push("check (VALUE = date_trunc('quarter', VALUE))")
        } else if (temporalType$.mode$ === sys_temporal_kind.year$) {
            checks$.push("check (VALUE = date_trunc('year', VALUE))")
        }
        return {base$: "timestamp(3)", checks$}
    }

    if (base$ === md_ref_union) return {base$: "uuid", checks$: unionReferenceChecks$(type$, members$)}
    throw new Error(`PostgreSQL domain definition is not defined for ${metadataTypeName$(type$)}`)
}

function referenceMembers$(type$: Md_root) {
    return [...(((type$ as typeof md_ref_union).types_refs_$ ?? []) as readonly Md_root[])]
}

function referenceSuffixCheck$(type$: Md_root, members$: readonly Md_root[]) {
    const suffixes$ = [...new Set(members$.map(member$ =>
        metadataTypeHex$(metadataCode$(member$)),
    ))].sort()
    if (!suffixes$.length) throw new Error(`${metadataTypeName$(type$)} has no reference members`)
    return `check (VALUE::text ~ ${sqlStringLiteral$(`(${suffixes$.join("|")})$`)})`
}

function unionReferenceChecks$(type$: Md_root, members$: readonly Md_root[]) {
    const declared$ = referenceMembers$(type$)
    if (declared$.includes(md_persistent)) return []
    if (!members$.length && declared$.some(isReferenceFamilyBase$)) return ["check (VALUE IS NULL)"]
    return [referenceSuffixCheck$(type$, members$)]
}

function persistentReferenceCheck$(type$: Md_root) {
    return `check (VALUE::text ~ ${sqlStringLiteral$(`${metadataTypeHex$(metadataCode$(type$))}$`)})`
}

function isPersistentMetadataType$(type$: Md_root | null): type$ is Md_root {
    return !!type$ && type$.prototype instanceof md_persistent
}

function hasPostgresRefIdentity$(type$: Md_root | null): type$ is Md_root {
    return !!type$ && (isPersistentMetadataType$(type$) || Object.getPrototypeOf(type$) === md_settings)
}

function isStructuralDataPathField$(field$: attr_field) {
    const rootType$ = field$.value_type$
    return field$ instanceof attr_data_path && !!rootType$ &&
        (rootType$ === md_root || rootType$.prototype instanceof md_object)
}

function isMetadataRoleCarrier$(field$: attr_field) {
    return field$ instanceof attr_type && field$.value_type$ === attr_field
}

function isRuntimeOnlyField$(field$: attr_field) {
    return field$ instanceof attr_unknown || field$ instanceof attr_event ||
        field$ instanceof attr_data_path && !isStructuralDataPathField$(field$)
}

function normalizedFieldValueType$(field$: attr_field): Md_root | null {
    if (isStructuralDataPathField$(field$)) return sys_integer
    if (isMetadataRoleCarrier$(field$)) return sys_integer
    if (isCharacteristicTypeField$(field$)) characteristicTypeChoices$(field$)
    if (field$ instanceof attr_type || field$ instanceof attr_type_list || field$.name$ in {type$: true}) return sys_any_type_id
    const materializedValueType$ = field$.value_type$
    const valueType$ = field$ instanceof attr_collection_list
        ? materializedValueType$?.fields_$?.value$?.value_type$
        : materializedValueType$
    if (field$ instanceof attr_collection_list && !valueType$) {
        throw new Error(`${field$.name$} materialized list row has no value$ type`)
    }
    if (valueType$?.prototype instanceof sys_enum) return sys_integer
    if (valueType$ === md_boolean) return sys_bool
    if (valueType$ === md_number) return sys_number
    if (valueType$ === md_string) return sys_string
    if (valueType$ === sys_multi_line_text) return sys_string
    if (valueType$ === md_temporal) return sys_data_time
    return valueType$ ?? null
}

function assertTypeDependency$(
    owner$: Md_root,
    source$: string,
    dependency$: Md_root | null,
    included$: Set<Md_root>,
    queue$: Md_root[],
) {
    if (!dependency$) throw new Error(`${metadataTypeName$(owner$)}.${source$} has no PostgreSQL value type`)
    if (included$.has(dependency$)) return
    if (dependency$ === md_memory_union || Object.getPrototypeOf(dependency$) === md_memory_union) {
        throw new Error(`${metadataTypeName$(owner$)}.${source$} uses ${metadataTypeName$(dependency$)}; md_memory_union is not included in PostgreSQL`)
    }
    const policy$ = postgresProjectionPolicy$(dependency$)
    if (policy$ !== "physical") {
        throw new Error(
            `${metadataTypeName$(owner$)}.${source$} targets ${metadataTypeName$(dependency$)}, ` +
            `whose PostgreSQL projection policy is ${policy$}`,
        )
    }
    if (metadataCode$(dependency$) >= 0) {
        throw new Error(
            `${metadataTypeName$(owner$)}.${source$} targets configuration type ${metadataTypeName$(dependency$)}, ` +
            `which is not included in configuration.children PostgreSQL projection`,
        )
    }
    included$.add(dependency$)
    queue$.push(dependency$)
}

function postgresMetadataTypes$(root$: Md_root) {
    const included$ = new Set<Md_root>()
    const queue$: Md_root[] = []
    const materializedTypes$ = [...Object.values(md_root.children)]
    const visitedMaterializedTypes$ = new Set<Md_root>()
    for (let index$ = 0; index$ < materializedTypes$.length; index$++) {
        const type$ = materializedTypes$[index$]
        if (visitedMaterializedTypes$.has(type$)) continue
        visitedMaterializedTypes$.add(type$)
        materializedTypes$.push(...Object.values(type$.children ?? {}))
    }
    const initialTypes$ = [
        sys_event_log_object,
        ...Object.values(root$.children ?? {}).filter(type$ => type$.parent_$ === root$),
        ...materializedTypes$.filter(type$ =>
            type$.folder_$ === "sys" || type$.folder_$?.startsWith("sys/")),
    ]
    for (const type$ of initialTypes$) {
        if (included$.has(type$)) continue
        const policy$ = postgresProjectionPolicy$(type$)
        if (policy$ === "logical-only") continue
        if (policy$ === "unsupported") {
            const base$ = Object.getPrototypeOf(type$) as Md_root | null
            throw new Error(
                `${metadataTypeName$(type$)} has unsupported PostgreSQL projection` +
                `${base$ ? ` (direct base ${metadataTypeName$(base$)})` : ""}`,
            )
        }
        included$.add(type$)
        queue$.push(type$)
    }

    for (let index$ = 0; index$ < queue$.length; index$++) {
        const type$ = queue$[index$]
        if (hasPostgresRefIdentity$(type$)) {
            assertTypeDependency$(type$, "version$", sys_integer, included$, queue$)
        }
        if (isPersistentMetadataType$(type$)) {
            assertTypeDependency$(type$, "predefined_name$", sys_pg_name_dollar, included$, queue$)
        }
        for (const field$ of valuesIncludingInherited(type$.fields_$ ?? {})) {
            if (isRuntimeOnlyField$(field$)) continue
            const valueType$ = normalizedFieldValueType$(field$)
            if (valueType$ && (valueType$ === md_blob || valueType$.prototype instanceof md_blob) &&
                (!isPersistentMetadataType$(type$) || !(field$ instanceof attr_scalar))) {
                throw new Error(`${metadataTypeName$(type$)}.${field$.name$}: blobs require a root scalar field of a persistent object`)
            }
            assertTypeDependency$(type$, field$.name$, normalizedFieldValueType$(field$), included$, queue$)
        }
        if (Object.getPrototypeOf(type$) === md_ref_union || Object.getPrototypeOf(type$) === md_scalar_ref_union) {
            for (const member$ of (type$ as typeof md_ref_union).types_$ ?? []) {
                if (isReferenceFamilyBase$(member$)) continue
                if (member$ === md_blob || member$.prototype instanceof md_blob) {
                    throw new Error(`${metadataTypeName$(type$)}: blob union members are not supported`)
                }
                assertTypeDependency$(type$, "types$", member$, included$, queue$)
            }
            if (Object.getPrototypeOf(type$) === md_scalar_ref_union) {
                const scalarUnion$ = type$ as typeof md_scalar_ref_union
                for (const {value$: variant$} of scalarUnion$.characteristic_string_types$ ?? []) {
                    assertTypeDependency$(type$, "characteristic_string_types$", variant$, included$, queue$)
                }
                for (const {value$: variant$} of scalarUnion$.characteristic_number_types$ ?? []) {
                    assertTypeDependency$(type$, "characteristic_number_types$", variant$, included$, queue$)
                }
            }
        }
    }
    return [...included$]
}

function postgresAttributeKind$(owner$: Md_root, field$: attr_field): PostgresAttributeKind$ {
    const base$ = Object.getPrototypeOf(owner$)
    if (base$ === md_accounting_register) {
        if (field$ instanceof attr_standard) return "s"
        const binding$ = accountingRegisterBinding$(owner$)
        if (binding$.dimensions$.some(d$ => d$.balance$ && d$.field$ === field$ || !(owner$ as typeof md_accounting_register).correspondence$ && d$.field$ === field$)) {
            return "d"
        }
        if (binding$.resources$.some(r$ => r$.field$ === field$ || r$.dr$ === field$ || r$.cr$ === field$)) {
            return "r"
        }
        return "a"
    }
    if (base$ === md_independent_info_register || base$ === md_info_register ||
        base$ === md_accumulation_register || base$ === md_turnover_register) {
        if (field$ instanceof attr_standard) return "s"
        if (field$.info_register_kind$ === sys_info_register_field_kind.dimension$) return "d"
        if (field$.info_register_kind$ === sys_info_register_field_kind.resource$) {
            return base$ === md_accumulation_register || base$ === md_turnover_register ? "r" : "i"
        }
        return "a"
    }
    if (isCharacteristicTypeField$(field$)) return "q"
    if (field$ instanceof attr_standard) return "s"
    if (isMetadataRoleCarrier$(field$)) return "a"
    if (field$ instanceof attr_type) return "q"
    if (isStructuralDataPathField$(field$)) return "t"
    if (field$ instanceof attr_register_resource) {
        return Object.getPrototypeOf(owner$) === md_info_register ? "i" : "r"
    }
    if (field$ instanceof attr_collection) return "t"
    if (field$ instanceof attr_memory || field$ instanceof attr_memory_union || field$ instanceof attr_persistent) return "e"
    return "a"
}

function postgresFieldTypeId$(field$: attr_field, context$: PostgresPayloadContext$) {
    const valueType$ = normalizedFieldValueType$(field$)
    if (!valueType$) throw new Error(`${field$.name$} has no PostgreSQL value type`)
    if (valueType$ === md_memory_union || Object.getPrototypeOf(valueType$) === md_memory_union) {
        throw new Error(`${field$.name$} uses memory union ${metadataTypeName$(valueType$)}; md_memory_union is not included in PostgreSQL`)
    }

    if (
        field$ instanceof attr_ref ||
        field$ instanceof attr_ref_list ||
        field$ instanceof attr_standard && isPersistentMetadataType$(valueType$)
    ) {
        const id$ = referenceDomainId$(valueType$)
        if (!context$.typeById$.has(id$)) {
            throw new Error(`${field$.name$} reference domain ${id$} is absent from PostgreSQL payload`)
        }
        return id$
    }

    const target$ = context$.mainTypeByToken$.get(valueType$)
    if (!target$) {
        throw new Error(`${field$.name$} targets ${metadataTypeName$(valueType$)}, which is absent from PostgreSQL payload`)
    }
    return target$.id
}

function postgresFieldId$(owner$: Md_root, field$: attr_field): string | number {
    const standardId$ = standardAttributeIds[field$.name$ as keyof typeof standardAttributeIds] as number | undefined
    const role$ = field$.metadata_$ as unknown as Md_root
    // The same name may be ordinary on another owner kind (catalog.active$,
    // document.description$). Preserve its committed positive identity.
    if (standardId$ !== undefined && (role$ === attr_standard || role$.prototype instanceof attr_standard || (field$.code$ === 0 || field$.code$ === standardId$))) return standardId$
    const code$ = Number(field$.code$)
    if (!Number.isInteger(code$) || code$ <= 0) {
        throw new Error(`${metadataTypeName$(owner$)}.${field$.name$} has invalid field code$ ${field$.code$}`)
    }
    return code$
}

function postgresTemporalPresentationFormat$(type$: typeof md_temporal, grouping$ = false): PostgresPresentationFormat$ {
    const {kind$, iso$, formatter$} = temporalFormat$(type$, type$.format$)
    const kindValues$ = kind$?.metadata_$.values_$
    const boundaryKind$ = kind$ === undefined || kind$ === kindValues$?.date_time$ ? "datetime"
        : kind$ === kindValues$?.date$ ? "date" : kind$ === kindValues$?.time$ ? "time"
            : kind$ === kindValues$?.timestamp$ ? "timestamp" : kind$ === kindValues$?.month$ ? "month"
                : kind$ === kindValues$?.quarter$ ? "quarter" : kind$ === kindValues$?.year$ ? "year" : undefined
    if (boundaryKind$ === undefined) throw new Error("Unknown temporal kind in PostgreSQL publication")
    if (iso$ && !grouping$) return {kind: "temporal", temporal_kind: boundaryKind$, iso: 1, parts: []}
    const sample$ = Date.UTC(2006, 10, 23, 17, 48, 59, 123)
    const resolved$ = formatter$.resolvedOptions()
    const parts$: ({literal: string} | {component: string, style?: string, names?: readonly string[]})[] = []
    if (kind$ !== undefined && kind$ === kindValues$?.quarter$) parts$.push({literal: "Q"}, {component: "quarter"}, {literal: " "})
    const sampleParts$ = formatter$.formatToParts(sample$)
    for (const [index$, part$] of sampleParts$.entries()) {
        if (part$.type === "literal") {
            // ICU versions disagree about the en-US separator before AM/PM.
            // Preserve the published narrow no-break space across authoring hosts.
            const beforePeriod$ = resolved$.locale === "en-US" && sampleParts$[index$ + 1]?.type === "dayPeriod"
            parts$.push({literal: beforePeriod$ && part$.value === " " ? "\u202f" : part$.value})
            continue
        }
        if (part$.type === "month" && resolved$.month && ["short", "long", "narrow"].includes(resolved$.month)) {
            parts$.push({
                component: "month",
                style: resolved$.month,
                names: Array.from({length: 12}, (_, month$) => formatter$.formatToParts(Date.UTC(2006, month$, 23, 17, 48, 59, 123))
                    .find(candidate$ => candidate$.type === "month")!.value),
            })
            continue
        }
        if (part$.type === "dayPeriod") {
            parts$.push({
                component: "dayPeriod",
                names: [0, 13].map(hour$ => formatter$.formatToParts(Date.UTC(2006, 10, 23, hour$, 48, 59, 123))
                    .find(candidate$ => candidate$.type === "dayPeriod")!.value),
            })
            continue
        }
        const style$ = part$.type === "fractionalSecond" ? String(resolved$.fractionalSecondDigits ?? 3)
            : String(resolved$[part$.type as "year" | "month" | "day" | "hour" | "minute" | "second"] ?? "numeric")
        parts$.push({component: part$.type, style: style$})
    }
    return {kind: "temporal", temporal_kind: boundaryKind$, hour_cycle: resolved$.hourCycle, parts: parts$}
}

function postgresPresentationFormat$(type$: Md_root, grouping$ = false): PostgresPresentationFormat$ {
    if (type$ === md_string || type$.prototype instanceof md_string) return {kind: "string"}
    if (type$ === md_boolean || type$.prototype instanceof md_boolean) {
        const boolean$ = type$ as typeof md_boolean
        return {kind: "boolean", true_text: boolean$.true_text$ || "Yes", false_text: boolean$.false_text$ || "No"}
    }
    if (type$ === md_number || type$.prototype instanceof md_number) {
        const number$ = type$ as typeof md_number
        const format$ = parseNumberFormat$(number$.format$)
        return {
            kind: "number",
            precision: effectiveNumberQualifiers$(number$).precision$,
            group: format$.group_separator$,
            decimal: format$.decimal_separator$,
            ...(format$.presentation_of_zero$ === undefined ? {} : {zero: format$.presentation_of_zero$}),
        }
    }
    if (type$ === md_temporal || type$.prototype instanceof md_temporal) {
        return postgresTemporalPresentationFormat$(type$ as typeof md_temporal, grouping$)
    }
    throw new Error(`${metadataTypeName$(type$)}: unsupported presentation field type`)
}

function postgresPresentationTemplate$(owner$: Md_root): readonly PostgresPresentationPart$[] {
    const implicit$ = (owner$ as Md_root & {readonly presentation_template$?: unknown}).presentation_template$ == null
    const document$ = owner$ === md_document || owner$.prototype instanceof md_document
    return effectivePresentationTemplate$(owner$).map(({field$, settings$}) => ({
        field_id: postgresFieldId$(owner$, field$),
        prefix: settings$.prefix$ ?? "",
        suffix: settings$.suffix$ ?? "",
        ...(settings$.optional$ === 1 ? {optional: 1 as const} : {}),
        ...(implicit$ && document$ && field$.name$ in {code$: 1} ? {system: 1 as const} : {}),
        format: postgresPresentationFormat$(field$.value_type$!),
    }))
}

type ExchangeShape$ = Pick<PostgresTypePayload$, "id" | "t_typ" | "new_name" | "typ" | "new_base" | "attributes">
type ExchangeKey$ = {target_type_id: string, key_ids: readonly (number | string)[]}

/** Conservative UTF-8 bound for both non-compressed B-tree tuples. Include
 * alignment, varlena headers and, for unions, the entire composite header. */
export function exchangeStorage$(plan$: string, key$: ExchangeKey$, types$: readonly ExchangeShape$[]) {
    const byId$ = new Map(types$.map(t$ => [t$.id, t$]))
    const target$ = byId$.get(key$.target_type_id)!
    const fail$ = (why$: string): never => { throw new Error(plan$ + "." + target$.new_name + ": " + why$) }
    const align$ = (n$: number) => Math.ceil(n$ / 8) * 8
    const size$ = (id$: string, seen$ = new Set<string>()): number => {
        const type$ = byId$.get(id$)
        if (!type$ || seen$.has(id$)) return fail$("unknown key type " + id$)
        if (type$.t_typ === "f" || type$.t_typ === "u" || type$.new_base === "uuid") return 16
        if (type$.typ === "md_boolean" || type$.typ === "md_temporal") return 8
        if (type$.typ === "md_number" && (type$.new_base === "integer" ||
            /^numeric\(([1-9]|1[0-5]),([0-9]|1[0-5])\)$/.test(type$.new_base ?? ""))) return 32
        const length$ = /^varchar\(([0-9]+)\)$/.exec(type$.new_base ?? "")
        if (length$) return align$(4 + Number(length$[1]) * 4)
        if (type$.t_typ === "c" && type$.typ === "md_scalar_ref_union")
            return 32 + type$.attributes.reduce((n$, f$) => n$ + size$(f$.new_type, new Set(seen$).add(id$)), 0)
        return fail$("no safe index size for " + type$.new_name)
    }
    const columns$ = key$.key_ids.map(id$ => target$.attributes.find(f$ => String(f$.id) === String(id$))
        ?? fail$("missing key field " + id$))
    if (!columns$.length && target$.typ !== "md_independent_info_register") fail$("missing queue key")
    if (columns$.length + 3 > 32) fail$("queue index allows at most 29 key fields")
    const bytes$ = columns$.reduce((n$, f$) => n$ + size$(f$.new_type), 0)
    // Header with optional null bitmap, plan id and node. The selection index also stores the number.
    if (64 + bytes$ > 2400) fail$("queue index width " + (64 + bytes$) + " exceeds 2400 bytes")
    const used$ = new Set(["plan_type_id$", "node_ref$", "message_no$", "change_id$", "channel_id$", "key_id$"])
    const key_names = columns$.map(f$ => {
        let name$ = f$.new_name
        if (used$.has(name$)) name$ = "a_key_" + String(f$.id).replace("-", "s")
        if (used$.has(name$) || new TextEncoder().encode(name$).length > 63) fail$("queue field collision " + name$)
        used$.add(name$)
        return name$
    })
    if (new TextEncoder().encode(target$.new_name).length > 63) fail$("target name exceeds 63 bytes")
    const preferred$ = target$.new_name + "$chngr"
    const occupied$ = new Set(types$.map(t$ => t$.new_name))
    const chngr_table_name = new TextEncoder().encode(preferred$).length <= 63 && !occupied$.has(preferred$)
        ? preferred$ : "a_exchange_q_" + target$.id
    if (occupied$.has(chngr_table_name)) fail$("queue name collision")
    return {chngr_table_name, key_names, index_bytes: [64 + bytes$, 56 + bytes$]}
}

function exchangeFieldSpec$(owner$: Md_root, field$: attr_field, context$: PostgresPayloadContext$) {
    const type$ = field$ instanceof attr_collection_list ? field$.value_type$?.fields_$.value$?.value_type$ : field$.value_type$
    const system$ = type$?.prototype instanceof sys_enum ? type$ : undefined
    const independent$ = owner$.prototype instanceof md_independent_info_register
    const mainFilter$ = independent$ && (field$.name$ in {period$: 1}
        ? (owner$ as typeof md_independent_info_register).main_filter_on_period$ !== false
        : field$.info_register_kind$ === sys_info_register_field_kind.dimension$ && field$.main_filter$ !== false)
    const choices$ = isCharacteristicTypeField$(field$) ? characteristicTypeChoices$(field$) :
        (field$ instanceof attr_type || field$ instanceof attr_type_list) && type$ ?
            [...context$.mainTypeByToken$.keys()].filter(t$ => (t$ === type$ || t$.prototype instanceof type$) &&
                t$ !== sys_event_log_entry && t$ !== md_dynamic_view && !(t$ as typeof md_persistent).reference_only_$ &&
                (t$.code$ > 0 && (t$.prototype instanceof md_catalog || t$.prototype instanceof md_document ||
                    t$.prototype instanceof md_characteristic_type_plan || t$.prototype instanceof md_chart_of_accounts ||
                    t$.prototype instanceof md_enum || t$.prototype instanceof md_exchange_plan) ||
                    t$.prototype instanceof md_number || t$.prototype instanceof md_string ||
                    t$.prototype instanceof md_temporal || t$.prototype instanceof md_boolean)) : undefined
    return {
        role: field$.metadata_$.name$,
        main_filter: mainFilter$,
        ...(field$ instanceof attr_type || field$ instanceof attr_type_list) && type$ === attr_field
            ? {value_target: "attr_field"} : {},
        ...choices$ ? {choices: choices$.map(t$ => context$.mainTypeByToken$.get(t$)?.id).filter(Boolean)} : {},
        ...system$ ? {system_enum: system$.name$, values: Object.fromEntries(Object.entries(system$.values_$)
            .map(([name$, val$]) => [name$, (val$ as sys_enum).id$]))} : {},
    }
}

function postgresFieldPayload$(owner$: Md_root, field$: attr_field, context$: PostgresPayloadContext$): PostgresAttributePayload$ | undefined {
    validateDimensionCheck$(field$, owner$)
    if (isRuntimeOnlyField$(field$)) return
    const name$ = assertPostgresIdentifier$(field$.name$, `${metadataTypeName$(owner$)}.${field$.name$}`)
    return {
        typ: postgresAttributeKind$(owner$, field$),
        id: postgresFieldId$(owner$, field$),
        new_name: name$,
        new_type: postgresFieldTypeId$(field$, context$),
        ...context$.exchange$ ? {exchange: exchangeFieldSpec$(owner$, field$, context$)} : {},
        included_in_representation: hasPostgresRefIdentity$(owner$) && isRepresentationField$(owner$, field$),
        indexing: fieldIndexingMode$(field$),
        ...folderCatalog$(owner$) && (!(field$ instanceof attr_standard) && Number(postgresFieldId$(owner$, field$)) > 0 ||
            owner$.prototype instanceof md_characteristic_type_plan && field$.name$ in {type$: 1}) ? {
            use_for: field$ instanceof attr_standard ? "for_item" : field$.use_for$ === sys_attribute_use.for_folder$ ? "for_folder" :
                field$.use_for$ === sys_attribute_use.for_folder_and_item$ ? "for_folder_and_item" : "for_item",
        } as const : {},
        ...owner$.prototype instanceof md_independent_info_register &&
            field$.info_register_kind$ === sys_info_register_field_kind.dimension$ &&
            (field$.master$ === true || context$.characteristicMasterFields$?.has(field$)) ? {
            is_master: true as const,
        } : {},
        ...field$.deny_incomplete_values$ === true ? {deny_incomplete_values: true} : {},
        included_in_search_representation: typeof field$.included_in_search_representation$ === "boolean" ? field$.included_in_search_representation$ : null,
    }
}

function validateAttributes$(owner$: Md_root, attributes$: readonly PostgresAttributePayload$[]) {
    const ids$ = new Set<string>()
    const names$ = new Set<string>()
    for (const attribute$ of attributes$) {
        const id$ = String(attribute$.id)
        if (ids$.has(id$)) throw new Error(`${metadataTypeName$(owner$)} has duplicate PostgreSQL field id ${id$}`)
        ids$.add(id$)
        if (names$.has(attribute$.new_name)) {
            throw new Error(`${metadataTypeName$(owner$)} has duplicate PostgreSQL field name ${attribute$.new_name}`)
        }
        names$.add(attribute$.new_name)
    }
}

function singleFieldChecks$(type$: Md_root, attributes$: readonly PostgresAttributePayload$[]) {
    const valueAttributes$ = attributes$.filter(attribute$ => attribute$.new_name !== "parent_id$")
    if (valueAttributes$.length < 2) {
        throw new Error(`${metadataTypeName$(type$)} single_field$ requires at least two PostgreSQL fields`)
    }
    const fields$ = valueAttributes$.map(attribute$ => `(VALUE)."${attribute$.new_name.replaceAll('"', '""')}"`)
    return [`check (num_nonnulls(${fields$.join(", ")}) = 1)`]
}

function postgresCompositePayload$(type$: Md_root, context$: PostgresPayloadContext$) {
    const physicalType$ = context$.mainTypeByToken$.get(type$)
    if (physicalType$?.t_typ === "c") return physicalType$
    if (physicalType$?.t_typ === "s") return context$.rawTypeByToken$.get(type$)
}

function postgresCompositeValue$(
    type$: Md_root,
    value$: unknown,
    context$: PostgresPayloadContext$,
): Record<string, unknown> {
    const physicalType$ = postgresCompositePayload$(type$, context$)
    if (!physicalType$) {
        throw new Error(`${metadataTypeName$(type$)} has no PostgreSQL composite payload`)
    }
    const target$ = isRef$(value$) ? refTarget$(value$) : value$
    if (!target$ || typeof target$ !== "object") {
        throw new Error(`${metadataTypeName$(type$)} composite value must be an object`)
    }
    const storage$ = (target$ as {[STORE_PATH]?: Record<string, unknown>})[STORE_PATH]
    if (!storage$) throw new Error(`${metadataTypeName$(type$)} composite value has no materialized storage`)
    const result$: Record<string, unknown> = {}
    for (const attribute$ of physicalType$.attributes) {
        const fieldId$ = String(attribute$.id)
        if (attribute$.new_name === "parent_id$") {
            // The shared collection codec supplies parent positions; other uses are roots.
            continue
        }
        const field$ = type$.fields_$?.[attribute$.new_name as keyof typeof type$.fields_$]
        if (!field$) {
            throw new Error(
                `${metadataTypeName$(type$)} has no field descriptor for PostgreSQL composite attribute ${attribute$.new_name}`,
            )
        }
        result$[fieldId$] = postgresPredefinedFieldValue$(field$, storage$[attribute$.new_name], context$)
    }
    return result$
}

function postgresUnionValue$(value$: unknown): unknown {
    if (value$ === null || value$ === undefined) return null
    if (!Array.isArray(value$) || value$.length !== 2) {
        throw new Error(`PostgreSQL union value must be [marker, value]: ${JSON.stringify(value$)}`)
    }
    const tag$ = value$[0]
    if (!Number.isInteger(tag$) || tag$ < 0 || tag$ > 4) {
        throw new Error(`Unknown PostgreSQL union marker: ${JSON.stringify(value$[0])}`)
    }
    return [tag$, value$[1]]
}

function postgresTypeValueToken$(
    field$: attr_field,
    value$: unknown,
) {
    if (typeof value$ === "function" &&
        (value$ === md_root || (value$ as Md_root).prototype instanceof md_root)) return value$ as Md_root
    throw new Error(`${field$.name$} type value must be a metadata class token`)
}

function postgresPredefinedFieldValue$(
    field$: attr_field,
    value$: unknown,
    context$: PostgresPayloadContext$,
) {
    if (isMetadataRoleCarrier$(field$)) {
        if (value$ === undefined || value$ === null) return null
        if (typeof value$ !== "function" || value$ === attr_field || !((value$ as Attr_field).prototype instanceof attr_field)) {
            throw new Error(`${field$.name$} value role must be a concrete metadata field class token`)
        }
        return metadataCode$(value$ as Attr_field)
    }
    const characteristicType$ = isCharacteristicTypeField$(field$)
    if (field$ instanceof attr_type || characteristicType$) {
        if (value$ === undefined || value$ === null) return ""
        const type$ = postgresTypeValueToken$(field$, value$)
        if (characteristicType$ && !characteristicTypeChoices$(field$).includes(type$)) {
            throw new Error(`${field$.name$} type ${metadataTypeName$(type$)} is not a member of the characteristic plan`)
        }
        const id$ = hasPostgresRefIdentity$(type$)
            ? referenceDomainId$(type$)
            : context$.mainTypeByToken$.get(type$)?.id
        if (!id$ || id$.length === 5 && id$.startsWith("2") || characteristicType$ && !context$.typeById$.has(id$)) {
            throw new Error(`${field$.name$} type ${metadataTypeName$(type$)} has no public PostgreSQL value type`)
        }
        return id$
    }
    if (value$ === undefined || value$ === null) return null
    const valueType$ = normalizedFieldValueType$(field$)
    if (typeof value$ === "boolean" && valueType$ &&
        (valueType$ === md_boolean || valueType$.prototype instanceof md_boolean)) {
        return value$ ? 1 : 0
    }
    if ((field$.value_type$ as {prototype?: unknown} | undefined)?.prototype instanceof sys_enum) {
        const rawId$ = (value$ as {readonly id$?: unknown} | null)?.id$
        if (typeof rawId$ === "number") return rawId$
        const jsonVal$ = field$.valueToJSON$(value$) as {readonly id$?: unknown} | number | null | undefined
        if (typeof jsonVal$ === "number") return jsonVal$
        if (jsonVal$ && typeof jsonVal$ === "object" && typeof jsonVal$.id$ === "number") return jsonVal$.id$
        throw new Error(`${field$.name$} sys_enum value has invalid id$`)
    }
    if (valueType$ && Object.getPrototypeOf(valueType$) === md_scalar_ref_union) {
        const serialized$ = field$.valueToJSON$(value$)
        return field$ instanceof attr_collection
            ? (serialized$ as unknown[]).map(postgresUnionValue$)
            : postgresUnionValue$(serialized$)
    }
    if (
        valueType$ &&
        Object.getPrototypeOf(valueType$) === md_memory_object &&
        field$ instanceof attr_collection
    ) {
        return rowCollectionToJSON$(
            value$, "0", field$ instanceof attr_tree,
            row$ => postgresCompositeValue$(valueType$, row$, context$),
        )
    }
    if (valueType$ && Object.getPrototypeOf(valueType$) === md_memory_object) {
        return postgresCompositeValue$(valueType$, value$, context$)
    }
    return field$.valueToJSON$(value$) ?? null
}

function postgresPredefinedValues$(
    type$: Md_root,
    physicalType$: MutablePostgresTypePayload$,
    context$: PostgresPayloadContext$,
): PostgresPredefinedValuePayload$[] {
    if (Object.getPrototypeOf(type$) === md_settings) {
        const entries$ = Object.entries(type$.values_$ ?? {})
        if (entries$.length !== 1) throw new Error(`${metadataTypeName$(type$)}: Settings requires exactly one value`)
        const [name$, value$] = entries$[0]
        return [{name: name$, ref: predefinedGuid$(1, metadataCode$(type$)),
            fields: postgresPredefinedFields$(type$, physicalType$, value$, name$, context$, {description$: type$.description$})}]
    }
    if (!isPersistentMetadataType$(type$)) return []

    const result$: PostgresPredefinedValuePayload$[] = []
    const seenRefs$ = new Set<string>()
    for (const [name$, value$] of Object.entries(type$.values_$ ?? {})) {
        if (value$ === type$.empty_value_$) continue
        if (!isRef$(value$)) {
            throw new Error(`${metadataTypeName$(type$)}.${name$} is not a persistent Ref`)
        }
        const guid$ = persistentGuid$(value$)
        if (!guid$) throw new Error(`${metadataTypeName$(type$)}.${name$} has an empty ref$`)
        const ref$ = assertMetadataGuidType$(guid$, metadataCode$(type$))
        if (seenRefs$.has(ref$)) {
            throw new Error(`${metadataTypeName$(type$)} has duplicate predefined ref$ ${ref$}`)
        }
        seenRefs$.add(ref$)

        const target$ = refTarget$(value$)
        const fields$ = postgresPredefinedFields$(type$, physicalType$, target$, name$, context$)
        result$.push({name: name$, ref: ref$, fields: fields$})
    }
    return result$
}

function postgresPredefinedFields$(
    type$: Md_root,
    physicalType$: MutablePostgresTypePayload$,
    target$: object,
    name$: string,
    context$: PostgresPayloadContext$,
    overrides$: Readonly<Record<string, unknown>> = {},
) {
    const storage$ = (target$ as unknown as {[STORE_PATH]: Record<string, unknown>})[STORE_PATH]
    if (!storage$) throw new Error(`${metadataTypeName$(type$)}.${name$} has no materialized storage`)
    const fields$: Record<string, unknown> = {}
    for (const attribute$ of physicalType$.attributes) {
        if (attribute$.new_name === "ref$") continue
        if (attribute$.new_name === "version$") {
            fields$[String(attribute$.id)] = 0
            continue
        }
        if (attribute$.new_name === "predefined_name$") {
            fields$[String(attribute$.id)] = Object.hasOwn(overrides$, attribute$.new_name)
                ? overrides$[attribute$.new_name]
                : name$
            continue
        }
        const field$ = type$.fields_$?.[attribute$.new_name as keyof typeof type$.fields_$]
        if (!field$) {
            throw new Error(
                `${metadataTypeName$(type$)}.${name$} has no field descriptor for PostgreSQL attribute ${attribute$.new_name}`,
            )
        }
        fields$[String(attribute$.id)] = postgresPredefinedFieldValue$(
            field$,
            Object.hasOwn(overrides$, attribute$.new_name)
                ? overrides$[attribute$.new_name]
                : storage$[attribute$.new_name],
            context$,
        )
    }
    return fields$
}

function registerQueryTypes$(
    context$: PostgresPayloadContext$,
    accountingMetaByTypeId$: ReadonlyMap<string, AccountingQueryMeta$> = new Map(),
): RegisterQueryType$[] {
    return [...context$.typeById$.values()]
        .filter(type$ => type$.t_typ === "t")
        .map(type$ => {
            const accounting$ = accountingMetaByTypeId$.get(type$.id)
            return {
                id: type$.id, name: type$.new_name, kind: type$.typ,
                periodicity: type$.register_periodicity,
                attributes: type$.attributes.map(attribute$ => {
                    const attributeType$ = context$.typeById$.get(attribute$.new_type)
                    return {
                        name: attribute$.new_name, kind: attribute$.typ,
                        typeId: attribute$.new_type,
                        memberTypeIds: attributeType$?.reference_type_ids?.map(id$ => id$.slice(-4)),
                        typeName: attributeType$?.new_name ?? "",
                        typeSchema: attributeType$?.typ === "md_shared_scalar" ? "app" : undefined,
                        baseType: attributeType$?.new_base,
                    }
                }),
                ...(accounting$ ? {accounting: accounting$} : {}),
            }
        })
}

function postgresDynamicViewValues$(
    root$: Md_root,
    schemaName$: string,
    physicalType$: MutablePostgresTypePayload$,
    context$: PostgresPayloadContext$,
    activeViews$: PostgresActiveDynamicViewPayload$[],
    queryViews$: PostgresDynamicQueryViewPayload$[],
    queryViewSources$: PostgresDynamicViewSource$[],
    adminSiteGuid$: string,
    resolvePredefinedSqlValue$: PredefinedSqlValueResolver$,
    accountingMetaByTypeId$: ReadonlyMap<string, AccountingQueryMeta$>,
): PostgresPredefinedValuePayload$[] {
    const result$: PostgresPredefinedValuePayload$[] = []
    const seenTypes$ = new Set<Md_root>()
    const seenRefs$ = new Set<string>()
    const seenQueryViewNames$ = new Set<string>()
    const types$ = [...Object.values(root$.children ?? {})]
    const dynamicViewTypeCode$ = metadataCode$(md_dynamic_view)

    for (let index$ = 0; index$ < types$.length; index$++) {
        const form$ = types$[index$]
        if (seenTypes$.has(form$)) continue
        seenTypes$.add(form$)
        types$.push(...Object.values(form$.children ?? {}))
        if (form$ !== md_form && !(form$.prototype instanceof md_form)) continue

        for (const field$ of valuesIncludingInherited(form$.fields_$ ?? {})) {
            if (field$.metadata_$ !== attr_dynamic_view) continue
            const source$ = field$.value_type$
            const target$ = source$ instanceof md_dynamic_view
                ? source$
                : typeof source$ === "function"
                    ? md_dynamic_view.adjust_value$(
                        (source$ as unknown as () => MdJsonInstance<md_dynamic_view>)(),
                        root$,
                    )
                    : undefined
            if (!target$) {
                throw new Error(`${metadataTypeName$(form$)}.${field$.name$} has no Dynamic View initializer or instance`)
            }
            assertDynamicViewSettings$(target$, `${metadataTypeName$(form$)}.${field$.name$}`)
            const storedRef$ = persistentGuid$(target$)
            if (!storedRef$) {
                throw new Error(
                    `${metadataTypeName$(form$)}.${field$.name$} has no stored Dynamic View ref$; ` +
                    `run Save to TS and reload before Save to PG`,
                )
            }
            const ref$ = assertMetadataGuidType$(storedRef$, dynamicViewTypeCode$)
            if (seenRefs$.has(ref$)) throw new Error(`Duplicate dynamic-view ref$ ${ref$}`)
            seenRefs$.add(ref$)
            const name$ = `${metadataTypeName$(form$)}$${field$.name$}`
            const mainTable$ = target$.main_table$
            const registerSource$ = target$.register_source$
            const operationRef$ = target$.register_operation$?.ref_guid_$
            const registerOperation$ = operationRef$ === q_register_virtual_operation.balance$.ref$.ref_guid_$ ? "balance"
                : operationRef$ === q_register_virtual_operation.turnovers$.ref$.ref_guid_$ ? "turnovers"
                    : operationRef$ === q_register_virtual_operation.slice_last$.ref$.ref_guid_$ ? "slice_last"
                        : operationRef$ === q_register_virtual_operation.slice_first$.ref$.ref_guid_$ ? "slice_first" : null
            const intervalOperation$ = operationRef$ === q_register_virtual_operation.balance_and_turnovers$.ref$.ref_guid_$
                ? "balance_and_turnovers" : registerOperation$ === "turnovers" ? "turnovers" : undefined
            if ((registerSource$ === null || registerSource$ === undefined) !== (registerOperation$ === null && !intervalOperation$)) {
                throw new Error(`${name$} requires a matching register_source$ and register_operation$`)
            }
            if (registerSource$ && (mainTable$ || !target$.custom_query$ || target$.query_text$.trim())) {
                throw new Error(`${name$} register virtual source needs custom result fields, no main_table$ and no query_text$`)
            }
            if (mainTable$ && (mainTable$ === md_object || !(mainTable$.prototype instanceof md_object))) {
                throw new Error(`${name$} main_table$ must identify a concrete table`)
            }
            if (!mainTable$ && !target$.custom_query$) {
                throw new Error(`${name$} without main_table$ requires a custom query`)
            }
            const mainPhysicalType$ = mainTable$ ? context$.mainTypeByToken$.get(mainTable$) : undefined
            const registerSourcePhysical$ = registerSource$ ? context$.mainTypeByToken$.get(registerSource$) : undefined
            if (registerSource$ && (!registerSourcePhysical$ || registerSourcePhysical$.t_typ !== "t" ||
                !registerOperation$ && !intervalOperation$ ||
                registerOperation$ === "balance" && !(registerSource$.prototype instanceof md_accumulation_register) ||
                intervalOperation$ === "balance_and_turnovers" && !(registerSource$.prototype instanceof md_accumulation_register) ||
                intervalOperation$ === "turnovers" && !(registerSource$.prototype instanceof md_accumulation_register || registerSource$.prototype instanceof md_turnover_register) ||
                registerOperation$?.startsWith("slice_") && (!registerSourcePhysical$.register_periodicity ||
                    registerSourcePhysical$.register_periodicity === "nonperiodic"))) {
                throw new Error(`${name$} has no compatible concrete register source`)
            }
            const registerResultTypeId$ = registerSourcePhysical$ ?
                `${registerOperation$ === "balance" ? "5" : registerOperation$ === "turnovers" && registerSource$?.prototype instanceof md_turnover_register ? "6" : "1"}${registerSourcePhysical$.id.slice(-4)}` : null
            if (mainTable$ && (!mainPhysicalType$ || mainPhysicalType$.t_typ !== "t")) {
                throw new Error(`${name$} main_table$ has no PostgreSQL table projection`)
            }
            const keyFields$ = [...(target$.key_fields$ ?? [])].map((entry$) => {
                const path$ = qFieldPathIds$(entry$)
                if (path$.length !== 1 || !Number.isSafeInteger(path$[0]) || path$[0] < 1) {
                    throw new Error(`${name$} key_fields$ must contain direct result-field ordinals`)
                }
                return path$[0]
            })
            const keyType$ = mainTable$
                ? mainTable$.prototype instanceof md_persistent ? "field_value" : "row_key"
                : target$.key_type$?.ref_guid_$ === q_dynamic_list_key_type.field_value$.ref$.ref_guid_$ ? "field_value"
                    : target$.key_type$?.ref_guid_$ === q_dynamic_list_key_type.row_key$.ref$.ref_guid_$ ? "row_key" : null
            if (!keyType$ || !mainTable$ && (!keyFields$.length || keyType$ === "field_value" && keyFields$.length !== 1 ||
                new Set(keyFields$).size !== keyFields$.length)) {
                throw new Error(`${name$} requires a valid field_value$ or row_key$ and ordered unique key_fields$`)
            }
            const declaredParameters$ = [...(target$.data_parameters$ ?? [])]
            const recorderField$ = (mainTable$?.fields_$ as Record<string, attr_field> | undefined)?.recorder$
            const requiredRecorder$ = declaredParameters$.length === 1 &&
                declaredParameters$[0].name$ === "recorder" &&
                declaredParameters$[0].use$?.ref_guid_$ === q_parameter_use.always$.ref$.ref_guid_$ &&
                declaredParameters$[0].value_type$ === recorderField$?.value_type$ &&
                recorderField$?.metadata_$ === attr_standard
            if (declaredParameters$.length && !requiredRecorder$ && !registerSource$ && !target$.custom_query$) {
                throw new Error(`${name$} supports only a required typed recorder parameter on a standard register source`)
            }
            const parameterSchema$: {name: string, type_id: PostgresTypeId$, required: boolean, is_list?: boolean, register_sources?: readonly string[]}[] = []
            if (registerSource$) {
                const seenParameterNames$ = new Set<string>()
                for (const parameter$ of declaredParameters$) {
                    const parameterName$ = parameter$.name$
                    const parameterType$ = parameter$.value_type$
                    const physicalParameterType$ = parameterType$ ? context$.mainTypeByToken$.get(parameterType$) : undefined
                    const boundaryName$ = parameterName$ === "at" || parameterName$ === "begin" || parameterName$ === "end"
                    const filterName$ = parameterName$ === "filter"
                    const periodicityName$ = parameterName$ === "periodicity"
                    if (!parameterName$ || seenParameterNames$.has(parameterName$) || !physicalParameterType$ ||
                        boundaryName$ && parameterType$ !== sys_register_boundary && parameterType$ !== sys_accounting_boundary ||
                        filterName$ && parameterType$ !== q_filter ||
                        periodicityName$ && parameterType$ !== q_register_turnover_periodicity ||
                        !boundaryName$ && !filterName$ && !periodicityName$) {
                        throw new Error(`${name$} has an unsupported or duplicate register parameter ${parameterName$}`)
                    }
                    if (intervalOperation$ ? parameterName$ === "at" :
                        parameterName$ !== "at" && !filterName$) {
                        throw new Error(`${name$} register parameter ${parameterName$} does not match the operation`)
                    }
                    seenParameterNames$.add(parameterName$)
                    parameterSchema$.push({name: parameterName$, type_id: physicalParameterType$.id,
                        required: parameter$.use$?.ref_guid_$ === q_parameter_use.always$.ref$.ref_guid_$})
                }
            }
            if (target$.custom_query$ && !registerSource$) {
                const seenParameterNames$ = new Set<string>()
                for (const parameter$ of declaredParameters$) {
                    const parameterName$ = parameter$.name$
                    const parameterType$ = parameter$.value_type$
                    const reference$ = parameterType$?.prototype instanceof md_persistent
                    const physical$ = parameterType$ && context$.mainTypeByToken$.get(parameterType$)
                    const boundary$ = parameterType$ === sys_register_boundary ||
                        parameterType$ === sys_register_document_position ||
                        parameterType$ === sys_accounting_boundary ||
                        parameterType$ === sys_accounting_position
                    const parameterTypeId$ = reference$ ? referenceDomainId$(parameterType$)
                        : physical$ && (physical$.t_typ === "u" || physical$.t_typ === "d" && physical$.typ !== "md_blob" || boundary$ && !parameter$.value_list_allowed$) ? physical$.id : undefined
                    if (!parameterName$ || !/^[a-z][a-z0-9_]{0,31}$/.test(parameterName$) ||
                        seenParameterNames$.has(parameterName$) || !parameterTypeId$ ||
                        !context$.typeById$.has(parameterTypeId$)) {
                        throw new Error(`${name$} has an unsupported or duplicate custom-query parameter ${parameterName$}`)
                    }
                    seenParameterNames$.add(parameterName$)
                    parameterSchema$.push({name: parameterName$, type_id: parameterTypeId$,
                        ...(parameter$.value_list_allowed$ ? {is_list: true} : {}),
                        required: parameter$.use$?.ref_guid_$ === q_parameter_use.always$.ref$.ref_guid_$})
                }
            }
            activeViews$.push({
                ref: ref$,
                view_name: name$,
                main_type_id: mainPhysicalType$?.id ?? null,
                custom_query: target$.custom_query$,
                key_type: keyType$,
                key_ordinals: mainTable$ ? [] : keyFields$,
                sites: postgresTypeSites$(form$, adminSiteGuid$),
                required_recorder: requiredRecorder$,
                register_source_type_id: registerSourcePhysical$?.id ?? null,
                register_result_type_id: registerResultTypeId$,
                register_operation: intervalOperation$ ?? registerOperation$,
                parameter_schema: parameterSchema$,
            })
            if (target$.custom_query$ && (!registerSource$ || intervalOperation$)) {
                if (!/^[a-z][a-z0-9_$]*$/.test(name$) || name$.length > 63) {
                    throw new Error(`${name$} is not a valid PostgreSQL custom-query View name`)
                }
                if (seenQueryViewNames$.has(name$)) {
                    throw new Error(`Duplicate custom-query View name ${name$}`)
                }
                seenQueryViewNames$.add(name$)
                const queryText$ = resolvePredefinedSqlValue$(
                    target$.query_text$.trim(),
                    `Custom-query View ${name$}`,
                )
                if (!intervalOperation$ && (!queryText$ || queryText$ === "--no sql")) {
                    throw new Error(`${name$} custom query text is empty`)
                }
                const queryLanguage$ = target$.query_language$
                if (queryLanguage$?.ref_guid_$ &&
                    !queryLanguage$.ref_guid_$.startsWith("00000000-0000-0000-0000-00000000") &&
                    queryLanguage$.ref_guid_$ !== q_dynamic_query_language.sql$.ref$.ref_guid_$ &&
                    queryLanguage$.ref_guid_$ !== q_dynamic_query_language.onec$.ref$.ref_guid_$) {
                    throw new Error(`${name$} has an unknown query language`)
                }
                const fieldOverrides$: {name: string, title?: string}[] = []
                for (const row$ of target$.fields$?.iterate(true) ?? []) {
                    const fieldValue$ = row$.field$
                    if (!fieldValue$ || typeof fieldValue$.field$ !== "string" || !fieldValue$.field$) continue
                    fieldOverrides$.push({
                        name: fieldValue$.field$,
                        ...(typeof fieldValue$.title$ === "string" && fieldValue$.title$
                            ? {title: fieldValue$.title$}
                            : {}),
                    })
                }
                const registerTypes$ = registerQueryTypes$(context$, accountingMetaByTypeId$)
                const intervalPlan$ = intervalOperation$ && registerSourcePhysical$
                    ? compileTurnoverSource$(schemaName$,registerTypes$.find(type$ => type$.id === registerSourcePhysical$.id)!,
                        intervalOperation$,registerTypes$,parameterSchema$.some(p$ => p$.name === "periodicity"),
                        fieldOverrides$.map(field$ => field$.name)) : undefined
                const compiled$ = intervalPlan$ ?? (queryLanguage$?.ref_guid_$ === q_dynamic_query_language.onec$.ref$.ref_guid_$
                    ? compileRegisterQuery$(queryText$, schemaName$,
                        parameterSchema$.map(parameter$ => ({
                            name: parameter$.name, typeId: parameter$.type_id,
                            typeName: context$.typeById$.get(parameter$.type_id)?.new_name ?? "",
                            typeSchema: context$.typeById$.get(parameter$.type_id)?.typ === "md_shared_scalar" ? "app" : undefined,
                            required: parameter$.required, isList: parameter$.is_list,
                            memberTypeIds: context$.typeById$.get(parameter$.type_id)?.reference_type_ids?.map(id$ => id$.slice(-4)),
                        })), registerTypes$)
                    : undefined)
                for (const warning$ of compiled$?.warnings ?? []) console.warn(`${name$}: ${warning$}`)
                for (const parameter$ of intervalPlan$ ? [] : parameterSchema$) {
                    const sources$ = compiled$?.boundarySources.get(parameter$.name)
                    if (sources$?.length) parameter$.register_sources = sources$
                    const typeName$ = context$.typeById$.get(parameter$.type_id)?.new_name
                    if ((typeName$ === "sys_register_boundary" || typeName$ === "sys_register_document_position" ||
                         typeName$ === "sys_accounting_boundary" || typeName$ === "sys_accounting_position") && !sources$?.length)
                        throw new Error(`${name$} boundary parameter ${parameter$.name} needs a compiled register source`)
                }

                queryViews$.push({
                    ref: ref$,
                    view_name: name$,
                    main_type_id: mainPhysicalType$?.id ?? null,
                    query_text: compiled$?.query ?? queryText$,
                    ...(intervalPlan$ ? {register_plans: intervalPlan$.plans} : {}),
                    ...(compiled$ ? {register_functions: compiled$.functions.map(function$ => ({
                        name: function$.name, signature: function$.signature, sql: function$.sql,
                        sourceTypeId: function$.sourceTypeId,
                        resultTypeId: function$.resultTypeId,
                        discriminatorName: function$.discriminatorName, accessQuery: function$.accessQuery,
                    }))} : {}),
                    auto_fill_available_fields: target$.auto_fill_enabled_$,
                    field_overrides: fieldOverrides$,
                })
                queryViewSources$.push({
                    form$: form$,
                    field$: field$,
                    target$: target$,
                    ref$: ref$,
                    view_name$: name$,
                })
            }
            result$.push({
                name: name$,
                ref: ref$,
                fields: postgresPredefinedFields$(md_dynamic_view, physicalType$, target$, name$, context$, {
                    description$: name$,
                    predefined_name$: null,
                    // Site validation may already have read the lazy field tree. Publish its typed value in either state.
                    fields$: target$.custom_query$ && (!registerSource$ || intervalOperation$) ? [] : target$.fields$,
                }),
            })
        }
    }
    return result$
}

function ordinaryTypeAttributes$(type$: Md_root, context$: PostgresPayloadContext$) {
    const attributes$: PostgresAttributePayload$[] = []
    if (hasPostgresRefIdentity$(type$)) {
        const integerType$ = context$.mainTypeByToken$.get(sys_integer)
        if (!integerType$) throw new Error("sys_integer is absent from PostgreSQL payload")
        const declaredRef$ = type$.fields_$?.ref$
        const refAttributeId$ = standardAttributeIds.ref$
        attributes$.push(
            declaredRef$
                ? {
                    typ: "d",
                    id: refAttributeId$,
                    new_name: "ref$",
                    new_type: postgresFieldTypeId$(declaredRef$, context$),
                }
                : {typ: "d", id: refAttributeId$, new_name: "ref$", new_type: referenceDomainId$(type$)},
            {
                typ: "a",
                id: standardAttributeIds.version$,
                new_name: "version$",
                new_type: integerType$.id,
            },
        )
        if (isPersistentMetadataType$(type$)) {
            const predefinedNameType$ = context$.mainTypeByToken$.get(sys_pg_name_dollar)
            if (!predefinedNameType$) throw new Error("sys_pg_name_dollar is absent from PostgreSQL payload")
            attributes$.push({
                typ: "s",
                id: standardAttributeIds.predefined_name$,
                new_name: "predefined_name$",
                new_type: predefinedNameType$.id,
            })
        }
    }

    if (context$.treeRowTypes$.has(type$)) {
        const integerType$ = context$.mainTypeByToken$.get(sys_integer)
        if (!integerType$) throw new Error("sys_integer is absent from PostgreSQL payload")
        attributes$.push({
            typ: "a",
            id: standardAttributeIds.parent_id$,
            new_name: "parent_id$",
            new_type: integerType$.id,
        })
    }

    for (const field$ of valuesIncludingInherited(type$.fields_$ ?? {})) {
        if (hasPostgresRefIdentity$(type$) && field$.name$ in {ref$: true}) continue
        if (isPersistentMetadataType$(type$) && field$.name$ in {predefined_name$: true}) continue
        const attribute$ = postgresFieldPayload$(type$, field$, context$)
        if (attribute$) attributes$.push(attribute$)
    }
    validateAttributes$(type$, attributes$)
    return attributes$
}

function registerAuxiliaryTypes$(type$: Md_root, source$: MutablePostgresTypePayload$): MutablePostgresTypePayload$[] {
    const base$ = Object.getPrototypeOf(type$)
    const dimensions$ = source$.attributes.filter(attribute$ => attribute$.typ === "d")
    const resources$ = source$.attributes.filter(attribute$ => attribute$.typ === "i" || attribute$.typ === "r")
    const ordinary$ = source$.attributes.filter(attribute$ => attribute$.typ === "a")
    const standard$ = (name$: string) => source$.attributes.find(attribute$ => attribute$.new_name === name$)
    const present$ = (attributes$: (PostgresAttributePayload$ | undefined)[]) =>
        attributes$.filter((attribute$): attribute$ is PostgresAttributePayload$ => attribute$ !== undefined)
    const auxiliary$ = (
        kind$: "slice_first" | "slice_last" | "balance" | "turnover",
        attributes$: PostgresAttributePayload$[],
    ): MutablePostgresTypePayload$ => ({
        t_typ: "t",
        typ: source$.typ,
        id: registerAuxiliaryTypeId$(type$, kind$),
        new_name: assertPostgresIdentifier$(`${source$.new_name}$${kind$}`, `${metadataTypeName$(type$)} ${kind$} table`),
        sites: source$.sites,
        before_write: [],
        on_write: [], before_delete: [], on_delete: [],
        attributes: attributes$,
        predefined_values: [],
        new_checks: [],
    })

    if (base$ === md_info_register || base$ === md_independent_info_register) {
        const sliceAttributes$ = present$([
            ...dimensions$,
            standard$("period$"),
            standard$("recorder$"),
            standard$("rn$"),
            ...resources$,
            ...ordinary$,
        ])
        const result$: MutablePostgresTypePayload$[] = []
        if ((type$ as typeof md_info_register).enable_totals_slice_first$) {
            result$.push(auxiliary$("slice_first", sliceAttributes$))
        }
        if ((type$ as typeof md_info_register).enable_totals_slice_last$) {
            result$.push(auxiliary$("slice_last", sliceAttributes$))
        }
        return result$
    }
    if (base$ === md_accumulation_register) {
        return [auxiliary$("balance", present$([standard$("period$"), ...dimensions$, ...resources$]))]
    }
    if (base$ === md_turnover_register) {
        return [auxiliary$("turnover", present$([standard$("period$"), ...dimensions$, ...resources$]))]
    }
    return []
}

function infoRegisterPeriodicityName$(type$: Md_root): MutablePostgresTypePayload$["register_periodicity"] {
    const independent$ = Object.getPrototypeOf(type$) === md_independent_info_register
    if (!independent$ && Object.getPrototypeOf(type$) !== md_info_register) return undefined
    const periodicity$ = (type$ as typeof md_info_register).periodicity$
    if (independent$ && (!periodicity$ || periodicity$ === sys_info_register_periodicity.empty_value_$ ||
        periodicity$ === sys_info_register_periodicity.nonperiodic$)) return undefined
    if (periodicity$ === sys_info_register_periodicity.nonperiodic$) return "nonperiodic"
    if (periodicity$ === sys_info_register_periodicity.second$) return "second"
    if (periodicity$ === sys_info_register_periodicity.day$) return "day"
    if (periodicity$ === sys_info_register_periodicity.month$) return "month"
    if (periodicity$ === sys_info_register_periodicity.quarter$) return "quarter"
    if (periodicity$ === sys_info_register_periodicity.year$) return "year"
    if (!independent$ && periodicity$ === sys_info_register_periodicity.recorder_position$) return "recorder_position"
    throw new Error(`${metadataTypeName$(type$)} has unsupported information-register periodicity`)
}

function persistentNumberingScope$(type$: Md_root): string | undefined {
    if (!(type$.prototype instanceof md_catalog || type$.prototype instanceof md_document || type$.prototype instanceof md_characteristic_type_plan || type$.prototype instanceof md_chart_of_accounts)) return
    const field$ = type$.fields_$.code$
    if (!field$) return
    const numberType$ = field$.value_type$
    const stringCode$ = numberType$ !== sys_uuid && numberType$?.prototype instanceof md_string
    if (!stringCode$ && !(numberType$?.prototype instanceof md_number)) return
    if (!numberingCodeType$(numberType$)) {
        throw new Error(`${metadataTypeName$(type$)}.code$ numbering requires an integer number type`)
    }
    if (type$.prototype instanceof md_document) {
        const period$ = (type$ as typeof md_document).codes_periodicity$
        return documentPeriodName$(period$ instanceof md_document_numerator ? period$.codes_periodicity$ : period$)
    }
    const series$ = (type$ as typeof md_catalog).codes_series$
    if (series$ === sys_codes_series.whole_catalog$) return "whole_catalog"
    const scope$ = series$ === sys_codes_series.within_owner$ ? "within_owner"
        : series$ === sys_codes_series.within_parent$ ? "within_parent" : undefined
    if (!scope$) throw new Error(`${metadataTypeName$(type$)} has invalid codes_series$`)
    const scopeField$ = scope$ === "within_owner" ? type$.fields_$.owner$ : type$.fields_$.parent$
    if (!scopeField$ || !(scopeField$.value_type$?.prototype instanceof md_persistent ||
        scopeField$.value_type$?.prototype instanceof md_ref_union)) {
        throw new Error(`${metadataTypeName$(type$)}.${scope$} requires a typed scope reference`)
    }
    return scope$
}

function fullUnionAttributes$(type$: Md_root, context$: PostgresPayloadContext$) {
    const union$ = type$ as typeof md_scalar_ref_union
    const attributes$: PostgresAttributePayload$[] = []
    const addBranch$ = (id$: string, target$: Md_root | undefined) => {
        if (!target$) return
        const physicalType$ = context$.mainTypeByToken$.get(target$)
        if (!physicalType$) {
            throw new Error(`${metadataTypeName$(type$)} branch ${id$} targets missing type ${metadataTypeName$(target$)}`)
        }
        attributes$.push({typ: "s", id: id$, new_name: id$, new_type: physicalType$.id})
    }
    addBranch$("b", union$.type_boolean_$)
    addBranch$("n", union$.type_number_$)
    addBranch$("t", union$.type_temporal_$)
    addBranch$("s", union$.type_string_$)
    if (referenceMembers$(type$).length) {
        const referenceTypeId$ = unionReferenceDomainId$(type$)
        if (!context$.typeById$.has(referenceTypeId$)) {
            throw new Error(`${metadataTypeName$(type$)} reference branch domain is absent from PostgreSQL payload`)
        }
        attributes$.push({typ: "s", id: "r", new_name: "r", new_type: referenceTypeId$})
    }
    if (!attributes$.length) throw new Error(`${metadataTypeName$(type$)} has no PostgreSQL union branches`)
    validateAttributes$(type$, attributes$)
    return attributes$
}

function validateReferenceMembers$(type$: Md_root, context$: PostgresPayloadContext$, members$: readonly Md_root[]) {
    for (const member$ of members$) {
        if (!isPersistentMetadataType$(member$)) {
            throw new Error(`${metadataTypeName$(type$)} reference member ${metadataTypeName$(member$)} is not persistent`)
        }
        if (!context$.mainTypeByToken$.has(member$)) {
            throw new Error(`${metadataTypeName$(type$)} reference member ${metadataTypeName$(member$)} is absent from PostgreSQL payload`)
        }
        const referenceTypeId$ = referenceDomainId$(member$)
        if (!context$.typeById$.has(referenceTypeId$)) {
            throw new Error(`${metadataTypeName$(type$)} reference member ${metadataTypeName$(member$)} has no PostgreSQL reference domain ${referenceTypeId$}`)
        }
    }
}

function postgresSiteName$(site$: md_site) {
    const target$ = isRef$(site$) ? refTarget$(site$) : site$
    const predefinedName$ = (target$ as any)[STORE_PATH].predefined_name$ as string
    if (!predefinedName$?.endsWith("$")) throw new Error(`Site has invalid predefined name`)
    return assertPostgresIdentifier$(predefinedName$.slice(0, -1), `${predefinedName$} site`)
}

function postgresAdminSiteGuid$(root$: Md_root) {
    for (const child$ of Object.values(root$.children ?? {})) {
        if (child$.parent_$ !== root$ || Object.getPrototypeOf(child$) !== md_site) continue
        for (const value$ of Object.values(child$.values_$)) {
            if (!(value$ instanceof md_site) || postgresSiteName$(value$) !== "admin") continue
            const guid$ = persistentGuid$(value$)
            if (!guid$) throw new Error(`Admin site has no persistent reference`)
            return guid$
        }
    }
    throw new Error(`Reserved admin site is unavailable`)
}

function postgresTypeSites$(type$: Md_root | md_root, adminSiteGuid$: string, includeAdmin$ = true) {
    const result$: string[] = includeAdmin$ ? [adminSiteGuid$] : []
    const storage$ = (type$ as Md_root & {
        readonly [STORE_PATH]?: {readonly sites$?: Iterable<{value$: md_site}>}
    })[STORE_PATH]
    for (const row$ of storage$?.sites$ ?? []) {
        if (!(row$.value$ instanceof md_site)) throw new Error(`Metadata value has invalid site reference`)
        const guid$ = persistentGuid$(row$.value$)
        if (!guid$) throw new Error(`Metadata value site has no persistent reference`)
        result$.push(guid$)
    }
    return [...new Set(result$)]
}

function postgresSites$(root$: Md_root) {
    const sites$ = new Map<string, number>()
    const ids$ = new Set<number>()
    for (const child$ of Object.values(root$.children ?? {})) {
        if (child$.parent_$ !== root$ || Object.getPrototypeOf(child$) !== md_site) continue
        for (const value$ of Object.values(child$.values_$)) {
            if (!(value$ instanceof md_site)) throw new Error(`${metadataTypeName$(child$)} has invalid site value`)
            const name$ = postgresSiteName$(value$)
            const guid$ = persistentGuid$(value$)
            const id$ = guid$ ? compactPredefinedRef$(guid$) : undefined
            if (!id$ || id$ > 7) throw new Error(`Site ${name$} must have a compact id in 1..7; slots 0, 8 and 9 are reserved`)
            if ((name$ === "admin") !== (id$ === 1)) throw new Error("Admin must be site 1")
            if (sites$.has(name$) || ids$.has(id$)) throw new Error(`Duplicate site ${name$}/${id$}`)
            sites$.set(name$, id$)
            ids$.add(id$)
        }
    }
    return [...sites$].map(([desc, id]) => ({desc, id}))
}

function validateReservedAppUserCode$(root$: Md_root) {
    const types$ = [...Object.values(root$.children ?? {})]
    const visited$ = new Set<Md_root>()
    for (let index$ = 0; index$ < types$.length; index$++) {
        const type$ = types$[index$]
        if (visited$.has(type$)) continue
        visited$.add(type$)
        types$.push(...Object.values(type$.children ?? {}))
        const code$ = Number(type$.code$)
        const appUserCatalog$ = metadataTypeName$(type$) === "app_user" && Object.getPrototypeOf(type$) === md_catalog
        if (appUserCatalog$ && code$ !== 1) {
            throw new Error(`Catalog app_user must have reserved code$ 1, found ${type$.code$}; Save to TypeScript first`)
        }
        if (!appUserCatalog$ && code$ === 1) {
            throw new Error(`${metadataTypeName$(type$)} cannot use reserved app_user catalog code$ 1`)
        }
    }
}

/** Earlier sources qualified the descriptive lifecycle comment. Procedure signatures and SQL stay exact. */
function portableTriggerHeader$(sql$: string) {
    return sql$.replace(/^(--<<MD\n-- Trigger type: on_configuration_(?:saved|pre_policies)\n-- Trigger OnConfiguration(?:Saved|PrePolicies): )[a-z][a-z0-9_]{0,62}\.(?=[a-z][a-z0-9_$]*\n--MD>>)/, "$1")
}

function postgresTriggers$(
    root$: Md_root,
    mainTypeByToken$: ReadonlyMap<Md_root, MutablePostgresTypePayload$>,
    adminSiteGuid$: string,
    resolvePredefinedSqlValue$: PredefinedSqlValueResolver$,
    documents$: Record<string, DocumentRecordBinding$>,
): PostgresTriggerProjection$ {
    const procedures$: PostgresTriggerPayload$[] = []
    const rlsPolicies$: PostgresTriggerPayload$[] = []
    const configurationSaved$: PostgresTriggerPayload$[] = []
    const configurationPrePolicies$: PostgresTriggerPayload$[] = []
    const onClientApplicationStart$: {procedureName$: string, sites$: readonly string[]}[] = []
    const onUserRequest$: {procedureName$: string, sites$: readonly string[]}[] = []
    const beforeView$: {procedureName$: string, sites$: readonly string[]}[] = []
    const custom$: PostgresCustomTrigger$[] = []
    const api$: (PostgresCustomTrigger$ & {readonly contract$: Record<string, unknown>})[] = [];
    validateApiServices$(root$, true);
    const fileNames$ = new Set<string>()
    const triggerCodes$ = new Map<number, string>()
    const explicitSelectRlsOwners$ = new Set<Md_root>()
    const unconditionalSelect$ = new Set<string>()
    const configurationTypes$ = Object.values(root$.children ?? {})
        .filter(type$ => type$.parent_$ === root$)
    for (const child$ of Object.values(root$.children ?? {})) {
        if (child$.parent_$ !== root$ || !(child$.prototype instanceof md_trigger || child$.prototype instanceof md_api_operation)) continue
        for (const [sourceName$, candidate$] of Object.entries(child$.values_$ ?? {})) {
            if (!(candidate$ instanceof md_trigger || candidate$ instanceof md_api_operation)) {
                throw new Error(`${metadataTypeName$(child$)}.${sourceName$} is not a trigger value`)
            }
            const kind$ = triggerKind$(candidate$)
            const exchange$ = candidate$ instanceof md_trigger ? exchangeOperation$(candidate$) : undefined
            const siteAwareTrigger$ = kind$ === sys_trigger_type.custom_trigger$ || (candidate$ instanceof md_api_operation) || kind$ === sys_trigger_type.before_view$ ||
                kind$ === sys_trigger_type.on_user_request$ || kind$ === sys_trigger_type.on_client_application_start$
            const explicitSites$ = postgresTypeSites$(candidate$ instanceof md_api_operation ? candidate$.service$ : candidate$, adminSiteGuid$, false)
            const fileName$ = triggerSqlFileName$(sourceName$, kind$)
            if (fileNames$.has(fileName$)) throw new Error(`Duplicate trigger SQL file ${fileName$}`)
            fileNames$.add(fileName$)
            const sql$ = candidate$.handler$
            if (!sql$?.trim()) throw new Error(`Trigger SQL file ${fileName$} is empty; Save to TypeScript first`)
            const normalizedSql$ = sql$.replace(/\r\n/g, "\n")
            const inputType$ = candidate$.in_type$
            const outputType$ = candidate$.out_type$
            const sourceNameWithoutSuffix$ = sourceName$.endsWith("$")
                ? sourceName$.slice(0, -1)
                : sourceName$
            const owner$ = candidate$ instanceof md_api_operation ? undefined : configurationTypes$
                .filter(type$ => sourceNameWithoutSuffix$.startsWith(`${metadataTypeName$(type$)}$`))
                .sort((left$, right$) => metadataTypeName$(right$).length - metadataTypeName$(left$).length)[0]
            const declaredSourceTypes$ = candidate$ instanceof md_trigger ? [...candidate$.event_source$].map(row$ => row$.value$) : []
            const rlsOperation$ = triggerRlsOperation$(kind$)
            const rlsPolicy$ = !!rlsOperation$
            const rlsSelect$ = rlsOperation$ === "SELECT"
            const globalTrigger$ = kind$ === sys_trigger_type.on_client_application_start$ ||
                kind$ === sys_trigger_type.on_user_request$ || kind$ === sys_trigger_type.on_configuration_saved$ ||
                kind$ === sys_trigger_type.on_configuration_pre_policies$ || kind$ === sys_trigger_type.custom_trigger$ || (candidate$ instanceof md_api_operation) || kind$ === sys_trigger_type.before_view$
            if (globalTrigger$ && owner$) {
                throw new Error(`Trigger ${sourceName$} must belong to the configuration trigger group; Save to TypeScript first`)
            }
            if (globalTrigger$ && declaredSourceTypes$.length) {
                throw new Error(`Trigger ${sourceName$} event_source$ must be empty for ${kind$.description$}`)
            }
            if (rlsPolicy$ && !owner$) {
                throw new Error(`Trigger ${sourceName$} ${kind$.description$} must belong to one persistent type`)
            }
            if (rlsPolicy$ && !rlsSelect$ && owner$ &&
                owner$ !== md_independent_info_register && !(owner$.prototype instanceof md_independent_info_register)) {
                throw new Error(`Trigger ${sourceName$} ${kind$.description$} is supported only for an independent information register`)
            }
            if (!globalTrigger$ && owner$ && (declaredSourceTypes$.length !== 1 || declaredSourceTypes$[0] !== owner$)) {
                throw new Error(
                    `Trigger ${sourceName$} event_source$ must contain only its owner ${metadataTypeName$(owner$)}; ` +
                    `Save to TypeScript first`,
                )
            }
            if (kind$ !== sys_trigger_type.custom_trigger$ && !(candidate$ instanceof md_api_operation) && (inputType$ !== null || outputType$ !== null)) {
                throw new Error(`Trigger ${sourceName$} in_type$/out_type$ are allowed only for CustomTrigger or API`)
            }
            if (!siteAwareTrigger$ && explicitSites$.length) {
                throw new Error(
                    `Trigger ${sourceName$} sites$ is allowed only for CustomTrigger, API, OnUserRequest, or OnClientApplicationStart`,
                )
            }

            const code$ = Number(candidate$.code$)
            if (!Number.isInteger(code$) || code$ <= 0 || code$ > 0x7FFFFFFF) {
                throw new Error(`Trigger ${sourceName$} has invalid code$ ${candidate$.code$}; Save to TypeScript first`)
            }
            const codeOwner$ = triggerCodes$.get(code$)
            if (codeOwner$) throw new Error(`Triggers ${sourceName$} and ${codeOwner$} have duplicate code$ ${code$}`)
            triggerCodes$.set(code$, sourceName$)

            const objectWriteTrigger$ = !(candidate$ instanceof md_api_operation) && (kind$ === sys_trigger_type.before_write$ || kind$ === sys_trigger_type.on_write$ ||
                kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$)
            const posting$ = kind$ === sys_trigger_type.posting$ || kind$ === sys_trigger_type.undo_posting$
            if (posting$ && !owner$ && !declaredSourceTypes$.length)
                throw new Error(`Trigger ${sourceName$} requires a document source`)
            const sourceTypes$ = owner$
                ? [owner$]
                : declaredSourceTypes$.length || !objectWriteTrigger$
                    ? declaredSourceTypes$
                    : configurationTypes$.filter(type$ => {
                        const target$ = mainTypeByToken$.get(type$)
                        return !!target$ && ["md_catalog", "md_document", "md_characteristic_type_plan", "md_exchange_plan", "md_chart_of_accounts", "md_settings"].includes(target$.typ)
                    })
            if (rlsPolicy$) {
                const targetType$ = owner$ ? mainTypeByToken$.get(owner$) : undefined
                if (!targetType$ || targetType$.t_typ !== "t") {
                    throw new Error(`Trigger ${sourceName$} targets unavailable PostgreSQL table ${owner$ ? metadataTypeName$(owner$) : "<none>"}`)
                }
            }
            const expectedHeader$ = `--<<MD\n${triggerManagedSql$(
                sourceName$,
                kind$,
                typeof inputType$ === "function" ? metadataTypeName$(inputType$) : undefined,
                typeof outputType$ === "function" ? metadataTypeName$(outputType$) : undefined,
                owner$ ? metadataTypeName$(owner$) : undefined,
                code$,
                objectWriteTrigger$ && triggerRegisterContext$(sourceTypes$),
            )}\n--MD>>`
            if (!portableTriggerHeader$(normalizedSql$).startsWith(expectedHeader$)) {
                throw new Error(`Trigger SQL file ${fileName$} has a stale generated header; Save to TypeScript first`)
            }
            const composedSql$ = postgresTriggerSource$(candidate$)
            if (!portableTriggerHeader$(composedSql$.replace(/\r\n/g, "\n")).startsWith(expectedHeader$)) {
                throw new Error(`Trigger SQL file ${fileName$} composition changed its managed header`)
            }
            const publishedSql$ = resolvePredefinedSqlValue$(composedSql$, `Trigger SQL file ${fileName$}`)
            if (kind$ === sys_trigger_type.on_configuration_saved$) {
                if (/\b(?:CREATE|DROP)\s+(?:OR\s+REPLACE\s+)?PROCEDURE\b|\bLANGUAGE\s+PLPGSQL\b|\$\$\s*BEGIN\b/i.test(normalizedSql$)) {
                    throw new Error(`Trigger SQL file ${fileName$} must contain direct OnConfigurationSaved commands, not a procedure block`)
                }
                configurationSaved$.push({file_name: fileName$, sql: publishedSql$})
                continue
            }
            if (kind$ === sys_trigger_type.on_configuration_pre_policies$) {
                configurationPrePolicies$.push({file_name: fileName$, sql: publishedSql$})
                continue
            }
            if (rlsPolicy$) {
                if (rlsSelect$) {
                    // Recognise only a single managed, literal allow. PostgreSQL
                    // verifies the installed policies before publishing this plan.
                    const id$ = mainTypeByToken$.get(owner$!)!.id
                    const body$ = publishedSql$.slice(publishedSql$.indexOf("--MD>>") + "--MD>>".length)
                    if (!explicitSelectRlsOwners$.has(owner$!) && kind$ === sys_trigger_type.rls_select_permissive$ &&
                        /^\s*USING\s*\(\s*true\s*\)\s*;\s*$/iu.test(body$)) unconditionalSelect$.add(id$)
                    else unconditionalSelect$.delete(id$)
                    explicitSelectRlsOwners$.add(owner$!)
                }
                rlsPolicies$.push({file_name: fileName$, sql: publishedSql$})
                continue
            }

            const procedureName$ = triggerProcedureName$(sourceName$)
            procedures$.push({file_name: fileName$, sql: publishedSql$})
            if (kind$ === sys_trigger_type.before_view$) {
                beforeView$.push({procedureName$: procedureName$, sites$: explicitSites$})
                continue
            }
            if (kind$ === sys_trigger_type.on_client_application_start$) {
                onClientApplicationStart$.push({procedureName$: procedureName$, sites$: explicitSites$})
                continue
            }
            if (kind$ === sys_trigger_type.on_user_request$) {
                onUserRequest$.push({procedureName$: procedureName$, sites$: explicitSites$})
                continue
            }
            if (kind$ === sys_trigger_type.custom_trigger$ || (candidate$ instanceof md_api_operation)) {
                const inputPayload$ = typeof inputType$ === "function" ? mainTypeByToken$.get(inputType$) : undefined
                const outputPayload$ = typeof outputType$ === "function" ? mainTypeByToken$.get(outputType$) : undefined
                if (!inputPayload$ || inputPayload$.t_typ !== "c" || inputPayload$.typ !== "md_memory_object" ||
                    inputType$!.parent_$ !== root$) {
                    throw new Error(`Trigger ${sourceName$}.in_type$ must reference a direct configuration Memory Object`)
                }
                if (!outputPayload$ || outputPayload$.t_typ !== "c" || outputPayload$.typ !== "md_memory_object" ||
                    outputType$!.parent_$ !== root$) {
                    throw new Error(`Trigger ${sourceName$}.out_type$ must reference a direct configuration Memory Object`)
                }
                for (const site$ of explicitSites$) {
                    if (!inputPayload$.sites.includes(site$) || !outputPayload$.sites.includes(site$)) {
                        throw new Error(
                            `Trigger ${sourceName$} site ${site$} is unavailable for its input or output type`,
                        )
                    }
                }
                const projection$: PostgresCustomTrigger$ = {
                    exchange$,
                    code$: code$,
                    procedureName$: procedureName$,
                    predefinedName$: sourceNameWithoutSuffix$,
                    ...(kind$ === sys_trigger_type.custom_trigger$ && sourceNameWithoutSuffix$ === "mcp" ? {httpInput$: siteHttpContract$(inputType$!, inputPayload$.attributes, false), httpOutput$: siteHttpContract$(outputType$!, outputPayload$.attributes, true)} : {}),
                    sites$: explicitSites$,
                    inputTypeId$: inputPayload$.id,
                    inputTypeName$: inputPayload$.new_name,
                    outputTypeId$: outputPayload$.id,
                    outputTypeName$: outputPayload$.new_name,
                };
                if ((candidate$ instanceof md_api_operation)) {
                    const apiSites$ = explicitSites$.length ? explicitSites$
                        : inputPayload$.sites.filter(site$ => outputPayload$.sites.includes(site$));
                    const rowAttributes$ = (rowType$: Md_memory_object) => {
                        const rowPayload$ = mainTypeByToken$.get(rowType$);
                        if (!rowPayload$ || rowPayload$.t_typ !== "c" || rowPayload$.typ !== "md_memory_object" || rowType$.parent_$ !== root$)
                            throw new Error(`API table row must reference a published direct configuration Memory Object`);
                        for (const site$ of apiSites$) if (!rowPayload$.sites.includes(site$))
                            throw new Error(`API table row ${rowPayload$.new_name} is unavailable for trigger site ${site$}`);
                        return rowPayload$.attributes;
                    };
                    const annotations$ = apiOperationAnnotations$(candidate$);
                    const ui$ = apiOperationUiResource$(candidate$);
                    const appOnly$ = candidate$.app_only$;
                    if (typeof appOnly$ !== "boolean") throw new Error("Invalid API app-only hint");
                    if (annotations$ !== null && (Object.keys(annotations$).length !== 4 ||
                        ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"].some(key$ => typeof annotations$[key$ as keyof typeof annotations$] !== "boolean")))
                        throw new Error(`API trigger ${sourceName$} has invalid wire annotations`);
                    api$.push({...projection$, contract$: {
                        name: sourceNameWithoutSuffix$, description: candidate$.description$,
                        ...(annotations$ !== null ? {annotations: annotations$} : {}),
                        ...(ui$ !== null ? {ui: ui$} : {}),
                        ...(appOnly$ ? {appOnly: true} : {}),
                        input: apiMemoryObjectContract$(inputType$!, inputPayload$.attributes, rowAttributes$),
                        output: apiMemoryObjectContract$(outputType$!, outputPayload$.attributes, rowAttributes$),
                    }});
                } else custom$.push(projection$);
                continue
            }

            const seenSourceTypes$ = new Set<Md_root>()
            for (const sourceType$ of sourceTypes$) {
                if (seenSourceTypes$.has(sourceType$)) continue
                seenSourceTypes$.add(sourceType$)
                const targetType$ = mainTypeByToken$.get(sourceType$)
                if (!targetType$ || targetType$.t_typ !== "t") {
                    throw new Error(`Trigger ${sourceName$} targets unavailable PostgreSQL table ${metadataTypeName$(sourceType$)}`)
                }
                if (posting$) {
                    const binding$ = documents$[targetType$.id]
                    if (!binding$ || targetType$.typ !== "md_document")
                        throw new Error(`Trigger ${sourceName$} requires a document with a posting binding`)
                    binding$[kind$ === sys_trigger_type.posting$ ? "posting" : "undo_posting"].push(procedureName$)
                } else if (kind$ === sys_trigger_type.before_write$ || kind$ === sys_trigger_type.on_write$) {
                    if (!["md_catalog", "md_document", "md_characteristic_type_plan", "md_exchange_plan", "md_chart_of_accounts", "md_settings"].includes(targetType$.typ) &&
                        !isRegisterMetadata$(sourceType$)) throw new Error(`Trigger ${sourceName$} cannot write ${metadataTypeName$(sourceType$)}`)
                    targetType$[kind$ === sys_trigger_type.before_write$ ? "before_write" : "on_write"].push(procedureName$)
                } else if (kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$) {
                    if (!["md_catalog", "md_document", "md_characteristic_type_plan", "md_exchange_plan", "md_chart_of_accounts", "md_settings"].includes(targetType$.typ)) {
                        throw new Error(`Trigger ${sourceName$} cannot delete ${metadataTypeName$(sourceType$)}`)
                    }
                    targetType$[kind$ === sys_trigger_type.before_delete$ ? "before_delete" : "on_delete"].push(procedureName$)
                } else {
                    throw new Error(`Trigger ${sourceName$} has unsupported trigger_type$`)
                }
            }
        }
    }
    for (const type$ of configurationTypes$) {
        if (Object.getPrototypeOf(type$) !== md_enum || explicitSelectRlsOwners$.has(type$)) continue
        const tableName$ = metadataTypeName$(type$)
        const policyName$ = "a_rls_enum_default"
        rlsPolicies$.push({
            file_name: `${tableName$}$default_read-rls_select_permissive.sql`,
            sql: `-- Generated by Save to PG for a configuration enum without explicit Select RLS.
DROP POLICY IF EXISTS ${policyName$} ON ${tableName$};
CREATE POLICY ${policyName$}
ON ${tableName$}
AS PERMISSIVE
FOR SELECT
TO r1_runtime
USING (true);`,
        })
    }
    return {documents$, procedures$, rlsPolicies$, unconditionalSelect$, configurationSaved$, configurationPrePolicies$, onClientApplicationStart$, onUserRequest$, beforeView$, custom$, api$}
}

function postgresTriggerDispatchSql$(
    schemaName$: string,
    physicalTypes$: readonly MutablePostgresTypePayload$[],
    triggers$: PostgresTriggerProjection$,
) {
    const dispatchSql$ = (
        phase$: "before_write" | "on_write" | "before_delete" | "on_delete" | "posting" | "undo_posting",
        contextType$: "a_document_post_ctx" | "a_delete_ctx" | "a_before_write_ctx" | "a_on_write_ctx" | "a_register_before_write_ctx" | "a_register_on_write_ctx",
        registerContext$ = false,
    ) => {
        const stateful$ = !registerContext$ && contextType$ !== "a_delete_ctx"
        const editable$ = contextType$ === "a_before_write_ctx"
        const posting$ = contextType$ === "a_document_post_ctx"
        const registerBefore$ = contextType$ === "a_register_before_write_ctx"
        const args$ = registerContext$ ? registerBefore$ ? ", in_old_rows, in_new_rows" : ", in_old_rows, in_stored_rows, in_memory_rows"
            : stateful$ ? ", in_object_row" : ""
        const signature$ = registerContext$ ? registerBefore$ ? ", anyarray, anyarray" : ", anyarray, anyarray, anyarray"
            : stateful$ ? ", anyelement" : ""
        const parameters$ = registerContext$ ? registerBefore$ ?
            ",\n    in_old_rows anyarray,\n    INOUT in_new_rows anyarray,\n    OUT result a_result,\n    OUT write_state jsonb" :
            ",\n    in_old_rows anyarray,\n    in_stored_rows anyarray,\n    INOUT in_memory_rows anyarray,\n    OUT result a_result,\n    OUT write_state jsonb"
            : editable$ ? ",\n    INOUT in_object_row anyelement,\n    OUT result a_result,\n    OUT write_state jsonb,\n    OUT document_mode text,\n    OUT sets a_document_set[],\n    OUT clear_blobs integer[]"
            : stateful$ ? ",\n    in_object_row anyelement" : ""
        const returns$ = registerContext$ || editable$ ? "record" : posting$ ? "a_document_post_outcome" : stateful$ ? "a_write_outcome" : "a_result"
        const finish$ = registerContext$ ? "result := out_result;\n    write_state := in_write_ctx.write_state;"
            : editable$ ? "result := out_result;\n    write_state := in_write_ctx.write_state;\n    document_mode := in_write_ctx.document_mode;\n    sets := in_write_ctx.sets;\n    clear_blobs := in_write_ctx.clear_blobs;"
            : posting$ ? "RETURN ROW(out_result, in_write_ctx.write_state, in_write_ctx.sets)::a_document_post_outcome;"
            : stateful$ ? "RETURN ROW(out_result, in_write_ctx.write_state, in_write_ctx.sets)::a_write_outcome;" : "RETURN out_result;"
        const procedureNames$ = [...new Set(phase$ === "posting" || phase$ === "undo_posting"
            ? Object.values(triggers$.documents$).flatMap(doc$ => doc$[phase$])
            : physicalTypes$
                .filter(type$ => ["md_independent_info_register", "md_info_register", "md_accumulation_register", "md_turnover_register", "md_accounting_register"].includes(type$.typ) === registerContext$)
                .flatMap(type$ => type$[phase$]))]
        const dispatchName$ = `a_${registerContext$ ? "register_" : ""}${phase$}_trigger_dispatch`
        const branches$ = procedureNames$.map((procedureName$, index$) => `${index$ ? "ELS" : ""}IF in_trigger_name = '${procedureName$}' THEN
        CALL ${procedureName$}(in_ctx, out_result, in_write_ctx${args$});`).join("\n    ")
        return `DROP FUNCTION IF EXISTS ${dispatchName$}(text, a_ctx, a_result, ${contextType$}${signature$}) CASCADE;
CREATE FUNCTION ${dispatchName$}(
    in_trigger_name text,
    in_ctx a_ctx,
    in_result a_result,
    in_write_ctx ${contextType$}${parameters$}
)
RETURNS ${returns$}
AS
$body$
DECLARE
    out_result a_result := in_result;
BEGIN
    ${branches$ || "IF false THEN\n        NULL;"}
    ELSE
        RAISE EXCEPTION 'Unknown write trigger procedure: %', in_trigger_name;
    END IF;
    ${finish$}
END;
$body$ LANGUAGE plpgsql;`
    }
    const triggerSitePredicateSql$ = (sites$: readonly string[], siteExpression$: string) => sites$.length
        ? `${siteExpression$} = ANY(ARRAY[${sites$.map(site$ => `'${site$}'::a_site_ref`).join(", ")}])`
        : "true"
    const globalTriggerSitePredicateSql$ = (sites$: readonly string[], siteExpression$: string) => sites$.length
        ? `${siteExpression$} = ANY(ARRAY[${sites$.map(site$ => `'${site$}'::a_site_ref`).join(", ")}])`
        : "true"
    const triggerListSql$ = (
        kind$: "on_client_application_start" | "on_user_request",
        triggers$: readonly {readonly procedureName$: string, readonly sites$: readonly string[]}[],
    ) =>
        `DROP FUNCTION IF EXISTS a_get_${kind$}_triggers() CASCADE;
DROP FUNCTION IF EXISTS a_get_${kind$}_triggers(a_site_ref) CASCADE;
CREATE FUNCTION a_get_${kind$}_triggers(in_site a_site_ref)
RETURNS text[]
AS
$body$
    SELECT array_remove(ARRAY[${triggers$.map(trigger$ =>
        `CASE WHEN ${globalTriggerSitePredicateSql$(trigger$.sites$, "in_site")} THEN '${trigger$.procedureName$}' END`
    ).join(", ")}]::text[], NULL);
$body$ LANGUAGE sql IMMUTABLE;`
    const globalDispatchSql$ = (
        kind$: "on_client_application_start" | "on_user_request",
        triggers$: readonly {readonly procedureName$: string, readonly sites$: readonly string[]}[],
    ) => {
        const branches$ = triggers$.map((trigger$, index$) => `${index$ ? "ELS" : ""}IF in_trigger_name = '${trigger$.procedureName$}' THEN
        CALL ${trigger$.procedureName$}(in_ctx, out_result);`).join("\n    ")
        return `DROP FUNCTION IF EXISTS a_${kind$}_trigger_dispatch(text, a_ctx, a_result) CASCADE;
CREATE FUNCTION a_${kind$}_trigger_dispatch(
    in_trigger_name text,
    in_ctx a_ctx,
    in_result a_result
)
RETURNS a_result
AS
$body$
DECLARE
    out_result a_result := in_result;
BEGIN
    ${branches$ || "IF false THEN\n        NULL;"}
    ELSE
        RAISE EXCEPTION 'Unknown ${kind$} trigger procedure: %', in_trigger_name;
    END IF;
    RETURN out_result;
END;
$body$ LANGUAGE plpgsql;`
    }
    const customLookupBranches$ = triggers$.custom$.filter(trigger$ => !trigger$.httpInput$).map(trigger$ =>
        `WHEN ${trigger$.code$} THEN CASE WHEN ${triggerSitePredicateSql$(trigger$.sites$, "in_site")} ` +
        `THEN '${trigger$.procedureName$}' END`).join("\n        ")
    const customLookupBody$ = customLookupBranches$
        ? `SELECT CASE in_trigger_id
        ${customLookupBranches$}
        ELSE NULL
    END;`
        : "SELECT NULL::text;"
    const customLookupSql$ = `DROP FUNCTION IF EXISTS a_get_custom_trigger_name_by_id(integer) CASCADE;
DROP FUNCTION IF EXISTS a_get_custom_trigger_name_by_id(integer, a_site_ref) CASCADE;
CREATE FUNCTION a_get_custom_trigger_name_by_id(in_trigger_id integer, in_site a_site_ref)
RETURNS text
AS
$body$
    ${customLookupBody$}
$body$ LANGUAGE sql IMMUTABLE;
DROP FUNCTION IF EXISTS a_get_custom_trigger_output_type_id(text) CASCADE;
CREATE FUNCTION a_get_custom_trigger_output_type_id(in_trigger_name text)
RETURNS text AS $body$
    ${triggers$.custom$.some(trigger$ => !trigger$.httpInput$) ? `SELECT CASE in_trigger_name
        ${triggers$.custom$.filter(trigger$ => !trigger$.httpInput$).map(trigger$ => `WHEN '${trigger$.procedureName$}' THEN '${trigger$.outputTypeId$}'`).join("\n        ")}
        ELSE NULL END;` : "SELECT NULL::text;"}
$body$ LANGUAGE sql IMMUTABLE;`
    const customBranches$ = triggers$.custom$.map((trigger$, index$) => `${index$ ? "ELS" : ""}IF in_trigger_name = '${trigger$.procedureName$}' THEN
        DECLARE
            input_value ${trigger$.inputTypeName$};
            output_value ${trigger$.outputTypeName$};
            output_expr text;
        BEGIN
            IF NOT (${triggerSitePredicateSql$(trigger$.sites$, "in_ctx.site")}) THEN
                CALL a_log_error(
                    inout_result.msg,
                    inout_result.failed,
                    'Custom trigger is unavailable for the current site'
                );
            ELSIF NOT EXISTS (
                SELECT 1
                  FROM a_type_map tm
                 WHERE tm.id = '${trigger$.inputTypeId$}'
                   AND in_ctx.site = ANY(tm.sites)
            ) THEN
                CALL a_log_error(
                    inout_result.msg,
                    inout_result.failed,
                    'Custom trigger input type ${trigger$.inputTypeName$} is unavailable for the current site'
                );
            ELSIF NOT EXISTS (
                SELECT 1
                  FROM a_type_map tm
                 WHERE tm.id = '${trigger$.outputTypeId$}'
                   AND in_ctx.site = ANY(tm.sites)
            ) THEN
                CALL a_log_error(
                    inout_result.msg,
                    inout_result.failed,
                    'Custom trigger output type ${trigger$.outputTypeName$} is unavailable for the current site'
                );
            ELSIF a_conf_ignored_json_field_count('${trigger$.inputTypeId$}', NULL, in_data) > 0 THEN
                CALL a_log_error(
                    inout_result.msg,
                    inout_result.failed,
                    'Custom trigger input contains unknown or malformed field ids'
                );
            ELSE
                EXECUTE 'SELECT (' || a_conf_json_value_sql('record', '${trigger$.inputTypeId$}', NULL, in_data) || ').*'
                    INTO STRICT input_value;${trigger$.exchange$ === "import" ? `
                input_value.allowed_mode$ := a_exchange_parameter(in_ctx, 'allowed_mode$');` : trigger$.exchange$ === "export" ? `
                input_value.export_id$ := nullif(input_value.export_id$, '00000000-0000-0000-0000-000000000000'::uuid);` : ""}
                CALL ${trigger$.procedureName$}(in_ctx, input_value, inout_result, output_value);
                IF NOT inout_result.failed THEN
                    output_expr := a_conf_full_json_expr('${trigger$.outputTypeId$}', '$1', false);
                    EXECUTE 'SELECT ' || output_expr INTO out_data USING output_value;
                END IF;
            END IF;
        END;`).join("\n    ")
    const customDispatchSql$ = `DROP FUNCTION IF EXISTS a_custom_trigger_dispatch(text, a_ctx, a_result, jsonb) CASCADE;
DROP PROCEDURE IF EXISTS a_custom_trigger_dispatch(text, a_ctx, a_result, jsonb, jsonb) CASCADE;
CREATE PROCEDURE a_custom_trigger_dispatch(
    in_trigger_name text,
    in_ctx a_ctx,
    INOUT inout_result a_result,
    in_data jsonb,
    INOUT out_data jsonb
)
AS
$body$
BEGIN
    out_data := NULL;
    ${customBranches$ || "IF false THEN\n        NULL;"}
    ELSE
        RAISE EXCEPTION 'Unknown custom trigger procedure: %', in_trigger_name;
    END IF;
END;
$body$ LANGUAGE plpgsql;`
    return [
        dispatchSql$("before_write", "a_before_write_ctx"),
        dispatchSql$("on_write", "a_on_write_ctx"),
        dispatchSql$("before_delete", "a_delete_ctx"),
        dispatchSql$("on_delete", "a_delete_ctx"),
        dispatchSql$("posting", "a_document_post_ctx"),
        dispatchSql$("undo_posting", "a_document_post_ctx"),
        dispatchSql$("before_write", "a_register_before_write_ctx", true),
        dispatchSql$("on_write", "a_register_on_write_ctx", true),
        triggerListSql$("on_client_application_start", triggers$.onClientApplicationStart$),
        globalDispatchSql$("on_client_application_start", triggers$.onClientApplicationStart$),
        triggerListSql$("on_user_request", triggers$.onUserRequest$),
        globalDispatchSql$("on_user_request", triggers$.onUserRequest$),
        customLookupSql$,
        customDispatchSql$,
        postgresApiDispatchSql$(schemaName$, triggers$.api$),
        postgresSiteApiDispatchSql$(schemaName$, triggers$.custom$),
        postgresViewDispatchSql$(schemaName$, triggers$.beforeView$),
    ].join("\n\n")
}

function postgresSiteApiDispatchSql$(schemaName$: string, triggers$: PostgresTriggerProjection$["custom$"]): string {
    const entries$ = triggers$.filter(trigger$ => trigger$.httpInput$);
    const admission$ = (trigger$: typeof entries$[number]) => `target = ${sqlStringLiteral$(trigger$.predefinedName$)} AND
        ${trigger$.sites$.length ? `ctx.site = ANY(ARRAY[${trigger$.sites$.map(site$ => `'${site$}'::a_site_ref`).join(",")}])` : "true"}
        AND EXISTS (SELECT FROM a_type_map WHERE id='${trigger$.inputTypeId$}' AND ctx.site=ANY(sites))
        AND EXISTS (SELECT FROM a_type_map WHERE id='${trigger$.outputTypeId$}' AND ctx.site=ANY(sites))`;
    const branches$ = entries$.map((trigger$, index$) => `${index$ ? "ELSIF" : "IF"} ${admission$(trigger$)} THEN
        encoded := jsonb_build_object(${Object.entries(trigger$.httpInput$!).map(([name$, id$]) => `'${id$}', request -> '${name$}'`).join(",")});
        CALL a_custom_trigger_dispatch('${trigger$.procedureName$}',ctx,result,encoded,data);
        IF result.failed OR a_hook_pending(ctx) IS NOT NULL THEN RETURN; END IF;
        output := jsonb_build_object(${Object.entries(trigger$.httpOutput$!).map(([name$, id$]) => `'${name$}', ${name$ === "headers" || name$ === "cookies" ? `(data ->> '${id$}')::jsonb` : `data -> '${id$}'`}`).join(",")});`).join("\n    ");
    return `CREATE OR REPLACE FUNCTION a_site_api_trigger_name(ctx a_ctx, target text)
RETURNS text LANGUAGE plpgsql STABLE AS $lookup$
BEGIN
    ${entries$.map(trigger$ => `IF ${admission$(trigger$)} THEN RETURN '${trigger$.procedureName$}'; END IF;`).join("\n    ")}
    RETURN NULL;
END;
$lookup$;
REVOKE ALL ON FUNCTION ${schemaName$}.a_site_api_trigger_name(${schemaName$}.a_ctx,text) FROM PUBLIC,r1_runtime;
CREATE OR REPLACE PROCEDURE a_site_api_dispatch(IN ctx a_ctx,
    INOUT result a_result, IN target text, IN request jsonb, INOUT output jsonb)
LANGUAGE plpgsql AS $dispatch$
DECLARE encoded jsonb; data jsonb;
BEGIN
    ${branches$ || "IF false THEN NULL;"}
    ELSE output := jsonb_build_object('status',404,'headers','{}'::jsonb,'body','','cookies','[]'::jsonb);
    END IF;
END; $dispatch$;
REVOKE ALL ON PROCEDURE ${schemaName$}.a_site_api_dispatch(${schemaName$}.a_ctx,${schemaName$}.a_result,text,jsonb,jsonb) FROM PUBLIC,r1_runtime;
${entries$.map(trigger$ => `REVOKE ALL ON PROCEDURE ${schemaName$}.${trigger$.procedureName$}(${schemaName$}.a_ctx,${schemaName$}.${trigger$.inputTypeName$},${schemaName$}.a_result,${schemaName$}.${trigger$.outputTypeName$}) FROM PUBLIC,r1_runtime;`).join("\n")}`;
}

function postgresApiDispatchSql$(schemaName$: string, triggers$: PostgresTriggerProjection$["api$"]): string {
    const contracts$ = JSON.stringify(triggers$.map(trigger$ => ({...trigger$.contract$, code: trigger$.code$,
        sites: trigger$.sites$, input_type: trigger$.inputTypeId$, output_type: trigger$.outputTypeId$}))).replaceAll("'", "''");
    const branches$ = triggers$.map((trigger$, index$) => `${index$ ? "ELSIF" : "IF"} in_name = ${sqlStringLiteral$(String(trigger$.contract$.name))} THEN
        encoded := a_api_map_json(data, definition -> 'input', true);
        IF a_conf_ignored_json_field_count('${trigger$.inputTypeId$}', NULL, encoded) > 0 THEN
            RAISE EXCEPTION 'Invalid API input field ids';
        END IF;
        EXECUTE 'SELECT (' || a_conf_json_value_sql('record', '${trigger$.inputTypeId$}', NULL, encoded) || ').*'
            INTO STRICT input_${index$};
        CALL ${trigger$.procedureName$}(ctx, input_${index$}, result, output_${index$});
        IF a_hook_pending(ctx) IS NOT NULL THEN RETURN; END IF;
        IF NOT result.failed THEN
            EXECUTE 'SELECT ' || a_conf_full_json_expr('${trigger$.outputTypeId$}', '$1', false)
                INTO encoded USING output_${index$};
            output := a_api_map_json(encoded, definition -> 'output', false);
        END IF;`).join("\n    ");
    return `CREATE OR REPLACE FUNCTION a_api_definition(in_site uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $definition$
    SELECT CASE WHEN count(*) > 0 THEN jsonb_build_object('operations', jsonb_agg(tool ORDER BY ordinal)) END
    FROM jsonb_array_elements('${contracts$}'::jsonb) WITH ORDINALITY AS published(tool, ordinal)
    WHERE (jsonb_array_length(tool -> 'sites') = 0 OR tool -> 'sites' @> jsonb_build_array(in_site::text))
      AND EXISTS (SELECT 1 FROM a_type_map t WHERE t.id = tool ->> 'input_type' AND in_site = ANY(t.sites))
      AND EXISTS (SELECT 1 FROM a_type_map t WHERE t.id = tool ->> 'output_type' AND in_site = ANY(t.sites));
$definition$;
REVOKE ALL ON FUNCTION ${schemaName$}.a_api_definition(uuid) FROM PUBLIC;
${triggers$.map(trigger$ => `REVOKE ALL ON PROCEDURE ${schemaName$}.${trigger$.procedureName$}(${schemaName$}.a_ctx, ${schemaName$}.${trigger$.inputTypeName$}, ${schemaName$}.a_result, ${schemaName$}.${trigger$.outputTypeName$}) FROM PUBLIC;`).join("\n")}
CREATE OR REPLACE PROCEDURE a_api_dispatch(
    IN ctx a_ctx, INOUT result a_result, IN in_name text, IN data jsonb, INOUT output jsonb
) LANGUAGE plpgsql AS $dispatch$
DECLARE
    definition jsonb;
    encoded jsonb;
${triggers$.map((trigger$, index$) => `    input_${index$} ${trigger$.inputTypeName$};
    output_${index$} ${trigger$.outputTypeName$};`).join("\n")}
BEGIN
    SELECT tool INTO definition FROM jsonb_array_elements(a_api_definition(ctx.site) -> 'operations') tool
        WHERE tool ->> 'name' = in_name;
    IF definition IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Unknown API trigger or unavailable site'; END IF;
    ${branches$ || "IF false THEN NULL;"}
    ELSE RAISE EXCEPTION 'Unknown API trigger';
    END IF;
END; $dispatch$;
REVOKE ALL ON PROCEDURE ${schemaName$}.a_api_dispatch(${schemaName$}.a_ctx, ${schemaName$}.a_result, text, jsonb, jsonb) FROM PUBLIC;`;
}

function postgresBlobStorageSql$(types$: readonly Md_root[]): string {
    const binary$ = persistentGuid$(sys_mime_type.binary$)
    if (!binary$) throw new Error("Binary MIME has no predefined reference")
    const policies$ = types$.filter(type$ => type$.prototype instanceof md_blob).map(type$ => {
        const blobType$ = type$ as typeof md_blob
        const max$ = blobType$.max_length$ || 0
        if (!Number.isInteger(max$) || max$ < 0 || max$ > 67108864) {
            throw new Error(`${type$.name$}: blob max_length$ must be between 0 and 64 MiB`)
        }
        const mime$ = blobType$.mime$ === sys_mime_type.empty_value_$ ? binary$ : persistentGuid$(blobType$.mime$)
        if (!mime$) throw new Error(`${type$.name$}: invalid default MIME`)
        const imageRole$ = blobType$.image_processing$?.id$ ?? 0
        const imageSource$ = blobType$.image_source$
        const imageMaxDimension$ = blobType$.image_max_dimension$ || 0
        const imageMaxPixels$ = blobType$.image_max_pixels$ || 0
        if (imageRole$ === 0) {
            if (imageSource$ || imageMaxDimension$ || imageMaxPixels$) throw new Error(`${type$.name$}: image processing settings require Source or Variant role`)
        } else if (imageRole$ === 1) {
            if (imageSource$) throw new Error(`${type$.name$}: image source must not reference another blob type`)
            if (max$ <= 0 || max$ > 10485760 || imageMaxDimension$ <= 0 || imageMaxDimension$ > 8192 || imageMaxPixels$ <= 0 || imageMaxPixels$ > 40000000) {
                throw new Error(`${type$.name$}: processed image source requires max_length 1..10 MiB, max dimension 1..8192, and max pixels 1..40000000`)
            }
        } else if (imageRole$ === 2) {
            if (!imageSource$ || !(imageSource$.prototype instanceof md_blob) || imageSource$.image_processing$?.id$ !== 1) {
                throw new Error(`${type$.name$}: image variant must reference a processed image source blob type`)
            }
            if (imageMaxDimension$ <= 0 || imageMaxDimension$ > 8192 || imageMaxPixels$) {
                throw new Error(`${type$.name$}: image variant requires max dimension 1..8192 and no independent max pixels`)
            }
        } else throw new Error(`${type$.name$}: unknown image processing role`)
        const imageSourceType$ = imageSource$ ? sqlStringLiteral$(physicalTypeId$(imageSource$)) : "NULL"
        return `(${sqlStringLiteral$(physicalTypeId$(type$))}, ${max$ || 67108864}, ${sqlStringLiteral$(mime$)}::uuid, ${imageRole$}, ${imageSourceType$}, ${imageMaxDimension$}, ${imageMaxPixels$})`
    })
    return `CREATE TABLE IF NOT EXISTS a_blob (
    owner uuid NOT NULL,
    field_id sys_integer NOT NULL CHECK (field_id > 0),
    version sys_integer NOT NULL CHECK (version > 0),
    mime ${referenceDomainName$(sys_mime_type)} NOT NULL,
    data bytea NOT NULL,
    PRIMARY KEY (owner, field_id)
);
ALTER TABLE a_blob ALTER COLUMN data SET STORAGE EXTERNAL;
REVOKE ALL ON a_blob FROM PUBLIC, r1_runtime;
CREATE OR REPLACE FUNCTION a_blob_type_policy(in_type_id text)
RETURNS TABLE(max_length integer, default_mime uuid, image_role integer, image_source_type text,
              image_max_dimension integer, image_max_pixels integer) AS $blob_policy$
SELECT p.max_length, p.default_mime, p.image_role, p.image_source_type, p.image_max_dimension, p.image_max_pixels FROM (
    VALUES ${policies$.length ? policies$.join(",\n           ") : `(''::text, 0, ${sqlStringLiteral$(binary$)}::uuid, 0, NULL::text, 0, 0)`}
) AS p(type_id, max_length, default_mime, image_role, image_source_type, image_max_dimension, image_max_pixels)
WHERE p.type_id = in_type_id
$blob_policy$ LANGUAGE sql STABLE;`
}

export function buildPostgresConfigurationPayload$(
    root$: Md_root,
    registeredSchema$: string,
    queryViewSources$: PostgresDynamicViewSource$[],
): PostgresConfigurationBuild$ {
    validateConfigurationSave$()
    validateReservedAppUserCode$(root$)

    const schemaName$ = assertPostgresSchemaIdentifier$(registeredSchema$)
    const adminSiteGuid$ = postgresAdminSiteGuid$(root$)
    const configurationSites$ = postgresSites$(root$)
    const siteValues$ = configurationSiteValues$(root$)
    validateMainFormSites$(Object.values(root$.children).map(class$ => ({class$})), siteValues$)
    const configurationSiteGuids$ = siteValues$.map(site$ => {
        const guid$ = persistentGuid$(site$)
        if (!guid$) throw new Error("Configuration site has no persistent reference")
        return guid$
    })

    const application$ = new Set(Object.values(root$.children))
    const exchange_plan_bindings = [...application$].filter(type$ => type$.prototype instanceof md_exchange_plan).map(plan$ => ({
        plan_type_id: physicalTypeId$(plan$),
        content: validateExchangePlan$(plan$ as typeof md_exchange_plan, application$).map(
            ({type$, auto_record, dependency_order, key_kind, filter$}) => ({
                target_type_id: physicalTypeId$(type$), auto_record, dependency_order, key_kind,
                key_ids: key_kind === "info_key" ? filter$.map(field$ => postgresFieldId$(type$, field$)) :
                    [key_kind === "recorder" ? standardAttributeIds.recorder$ : standardAttributeIds.ref$],
            })),
    }))
    const metadataTypes$ = postgresMetadataTypes$(root$)
    const numeratorValues$ = new Set(Object.values(root$.children).filter(type$ => type$.prototype instanceof md_document_numerator)
        .flatMap(type$ => Object.values(type$.values_$)).filter((value$): value$ is md_document_numerator => value$ instanceof md_document_numerator))
    const numerators = [...numeratorValues$].map(value$ => {
        validateNumerator$(value$)
        if (!Number.isInteger(value$.code$) || value$.code$ <= 0) throw new Error("Unallocated document numerator " + value$.predefined_name$)
        return {id: "n" + value$.code$, name: value$.predefined_name$, code_type: physicalTypeId$(value$.code_type$!),
            periodicity: documentPeriodName$(value$.codes_periodicity$), check_unique: value$.check_unique$ !== false}
    })
    for (const type$ of metadataTypes$) {
        validateRequiredStandardFields$(type$)
        validateChartOfAccounts$(type$)
        validateIndependentInfoRegister$(type$)
        validateRecorderRegister$(type$)
        validateRepresentationFields$(type$, [...valuesIncludingInherited(type$.fields_$ ?? {})])
    }
    validateSystemFieldCodes$(metadataTypes$)
    const treeRowTypes$ = new Set<Md_root>()
    const expandedReferences$ = new Map<Md_root, readonly Md_root[]>()
    for (const type$ of metadataTypes$) {
        if (type$.prototype instanceof md_ref_union || type$.prototype instanceof md_scalar_ref_union) {
            expandedReferences$.set(type$, expandReferenceMembers$(referenceMembers$(type$), metadataTypes$))
        }
    }
    for (const metadataType$ of metadataTypes$) {
        for (const field$ of valuesIncludingInherited(metadataType$.fields_$ ?? {})) {
            if (!(field$ instanceof attr_tree)) continue
            const rowType$ = normalizedFieldValueType$(field$)
            if (rowType$) treeRowTypes$.add(rowType$)
        }
    }
    const mainTypeByToken$ = new Map<Md_root, MutablePostgresTypePayload$>()
    const rawTypeByToken$ = new Map<Md_root, MutablePostgresTypePayload$>()
    const typeById$ = new Map<PostgresTypeId$, MutablePostgresTypePayload$>()
    const typeByName$ = new Map<string, MutablePostgresTypePayload$>()
    const metadataTypeByPostgresId$ = new Map<PostgresTypeId$, Md_root>()
    const physicalTypes$: MutablePostgresTypePayload$[] = []

    const registerType$ = (type$: MutablePostgresTypePayload$, metadataType$?: Md_root, configurationOwned$ = true) => {
        const existingId$ = typeById$.get(type$.id)
        if (existingId$) {
            throw new Error(`PostgreSQL physical type id ${type$.id} is shared by ${existingId$.new_name} and ${type$.new_name}`)
        }
        const existingName$ = typeByName$.get(type$.new_name)
        if (existingName$) {
            throw new Error(`PostgreSQL physical type name ${type$.new_name} is shared by ids ${existingName$.id} and ${type$.id}`)
        }
        typeById$.set(type$.id, type$)
        typeByName$.set(type$.new_name, type$)
        if (metadataType$) metadataTypeByPostgresId$.set(type$.id, metadataType$)
        if (configurationOwned$) physicalTypes$.push(type$)
    }

    for (const metadataType$ of metadataTypes$) {
        const members$ = expandedReferences$.get(metadataType$) ?? []
        const referenceProperties$ = expandedReferences$.has(metadataType$) ? {
            reference_type_ids: members$.map(physicalTypeId$),
            ...(referenceMembers$(metadataType$).some(isReferenceFamilyBase$) ? {reference_family: true} : {}),
        } : undefined
        const storage$ = postgresTypeStorage$(metadataType$)
        const superName$ = postgresMetadataSuperName$(metadataType$)
        const name$ = assertPostgresIdentifier$(metadataTypeName$(metadataType$), metadataTypeName$(metadataType$))
        const period$ = metadataType$.prototype instanceof md_document ? (metadataType$ as typeof md_document).codes_periodicity$ : undefined
        validateDocumentNumerator$(metadataType$, metadataType$.fields_$.code$?.value_type$, period$, numeratorValues$)
        const scope$ = persistentNumberingScope$(metadataType$)
        const type$: MutablePostgresTypePayload$ = {
            t_typ: storage$,
            typ: superName$,
            id: storage$ === "u" ? postgresTypeId$(metadataType$, 0) : physicalTypeId$(metadataType$),
            new_name: name$,
            sites: isConfigurationApplicationUser$(metadataType$, root$)
                ? [...configurationSiteGuids$] : postgresTypeSites$(metadataType$, adminSiteGuid$),
            before_write: [],
            on_write: [], before_delete: [], on_delete: [],
            register_periodicity: infoRegisterPeriodicityName$(metadataType$),
            ...(scope$ ? {numbering_scope: scope$,
                numbering_series_id: period$ instanceof md_document_numerator ? "n" + period$.code$ : physicalTypeId$(metadataType$),
                auto_numbering: (metadataType$ as typeof md_document).auto_numbering$ !== false,
                check_unique: (period$ instanceof md_document_numerator ? period$.check_unique$ : (metadataType$ as typeof md_document).check_unique$) !== false} : {}),
            ...(hasPostgresRefIdentity$(metadataType$) ? {presentation_template: postgresPresentationTemplate$(metadataType$)} : {}),
            ...(metadataType$.prototype instanceof md_exchange_plan && (metadataType$ as typeof md_exchange_plan).presentation_template$ == null &&
                typeof metadataType$.fields_$.description$?.included_in_representation$ !== "boolean" &&
                effectivePresentationTemplate$(metadataType$).length === 1 ? {node_default_presentation: true as const} : {}),
            ...(storage$ === "u" ? referenceProperties$ : {}),
            attributes: [],
            predefined_values: [],
            new_checks: [],
        }
        if ((storage$ === "d" || storage$ === "u") && !isSharedScalar$(metadataType$)) {
            const domain$ = domainDefinition$(metadataType$, members$)
            type$.new_base = domain$.base$
            type$.new_checks = domain$.checks$
        }
        registerType$(type$, metadataType$)
        mainTypeByToken$.set(metadataType$, type$)

        if (storage$ === "s") {
            type$.new_base = `"${rawCompositeName$(metadataType$)}"`
            const rawType$: MutablePostgresTypePayload$ = {
                t_typ: "r",
                typ: superName$,
                id: internalTypeId$(metadataType$),
                new_name: rawCompositeName$(metadataType$),
                sites: [],
                before_write: [],
                on_write: [], before_delete: [], on_delete: [],
                attributes: [],
                predefined_values: [],
                new_checks: [],
            }
            registerType$(rawType$, metadataType$)
            rawTypeByToken$.set(metadataType$, rawType$)
        }

        if (hasPostgresRefIdentity$(metadataType$)) {
            registerType$({
                t_typ: "f",
                typ: superName$,
                id: referenceDomainId$(metadataType$),
                new_name: referenceDomainName$(metadataType$),
                sites: [],
                before_write: [],
                on_write: [], before_delete: [], on_delete: [],
                attributes: [],
                predefined_values: [],
                new_base: "uuid",
                new_checks: [persistentReferenceCheck$(metadataType$)],
                reference_type_ids: [physicalTypeId$(metadataType$)],
            }, metadataType$)
        }

        if (Object.getPrototypeOf(metadataType$) === md_scalar_ref_union && referenceMembers$(metadataType$).length) {
            registerType$({
                t_typ: "u",
                typ: "md_scalar_ref_union",
                id: unionReferenceDomainId$(metadataType$),
                new_name: unionReferenceDomainName$(metadataType$),
                sites: [],
                before_write: [],
                on_write: [], before_delete: [], on_delete: [],
                attributes: [],
                predefined_values: [],
                new_base: "uuid",
                new_checks: unionReferenceChecks$(metadataType$, members$),
                ...referenceProperties$,
            }, metadataType$)
        }
    }

    // Bootstrap-owned storage participates in query typing but never in configuration DDL.
    const journalTable$: MutablePostgresTypePayload$ = {
        t_typ: "t", typ: "md_catalog", id: physicalTypeId$(sys_event_log_entry), new_name: "a_event_log",
        sites: [...new Set(physicalTypes$.flatMap(type$ => type$.sites))],
        before_write: [], on_write: [], before_delete: [], on_delete: [], attributes: [], predefined_values: [], new_checks: [],
    }
    registerType$(journalTable$, sys_event_log_entry, false)
    mainTypeByToken$.set(sys_event_log_entry, journalTable$)
    registerType$({
        ...journalTable$, t_typ: "f", id: referenceDomainId$(sys_event_log_entry), new_name: "a_event_log_ref",
        sites: [], reference_type_ids: [journalTable$.id],
    }, sys_event_log_entry, false)

    const characteristicMasterFields$ = new Set<attr_field>()
    for (const metadataType$ of metadataTypes$) {
        if (!(metadataType$.prototype instanceof md_catalog || metadataType$.prototype instanceof md_document)) continue
        const binding$ = (metadataType$ as typeof md_catalog | typeof md_document).characteristics_binding_$?.()
        if (!binding$) continue
        if (binding$.register_object$) characteristicMasterFields$.add(binding$.register_object$)
        if (binding$.register_property$) characteristicMasterFields$.add(binding$.register_property$)
    }
    const context$: PostgresPayloadContext$ = {mainTypeByToken$, rawTypeByToken$, typeById$, treeRowTypes$, characteristicMasterFields$, exchange$: !!exchange_plan_bindings.length}
    for (const metadataType$ of metadataTypes$) {
        if (
            Object.getPrototypeOf(metadataType$) === md_ref_union ||
            Object.getPrototypeOf(metadataType$) === md_scalar_ref_union
        ) validateReferenceMembers$(metadataType$, context$, expandedReferences$.get(metadataType$)!)
        const physicalType$ = mainTypeByToken$.get(metadataType$)!
        if (physicalType$.t_typ === "d" || physicalType$.t_typ === "u") continue
        if (physicalType$.t_typ === "s") {
            const rawType$ = rawTypeByToken$.get(metadataType$)
            if (!rawType$) throw new Error(`${metadataTypeName$(metadataType$)} has no Raw PostgreSQL composite payload`)
            rawType$.attributes = ordinaryTypeAttributes$(metadataType$, context$)
            physicalType$.new_checks = singleFieldChecks$(metadataType$, rawType$.attributes)
            continue
        }
        physicalType$.attributes = Object.getPrototypeOf(metadataType$) === md_scalar_ref_union
            ? fullUnionAttributes$(metadataType$, context$)
            : ordinaryTypeAttributes$(metadataType$, context$)
    }
    for (const metadataType$ of metadataTypes$) {
        const physicalType$ = mainTypeByToken$.get(metadataType$)!
        for (const auxiliaryType$ of registerAuxiliaryTypes$(metadataType$, physicalType$)) {
            registerType$(auxiliaryType$, metadataType$)
        }
    }
    for (const metadataType$ of metadataTypes$) {
        const physicalType$ = mainTypeByToken$.get(metadataType$)!
        physicalType$.predefined_values = postgresPredefinedValues$(metadataType$, physicalType$, context$)
    }
    const resolvePredefinedSqlValue$ = predefinedSqlValueResolver$(physicalTypes$)
    const accountingProjection$ = postgresAccountingBindings$(context$)
    const triggers$ = postgresTriggers$(
        root$, mainTypeByToken$, adminSiteGuid$, resolvePredefinedSqlValue$, accountingProjection$.bindings$.document,
    )
    // The grouped read compares the journal and account projections. Only
    // the two explicit grants together make this comparison redundant.
    for (const [id$, meta$] of accountingProjection$.queryMetaByTypeId$) {
        if (triggers$.unconditionalSelect$.has(id$) && triggers$.unconditionalSelect$.has(meta$.coaTypeId)) {
            accountingProjection$.bindings$.register[id$].unconditional_read = true
            accountingProjection$.queryMetaByTypeId$.set(id$, {...meta$, unconditionalRead: true})
        }
    }
    const dynamicViewPhysicalType$ = mainTypeByToken$.get(md_dynamic_view)
    if (!dynamicViewPhysicalType$) throw new Error("md_dynamic_view is absent from PostgreSQL payload")
    const activeDynamicViews$: PostgresActiveDynamicViewPayload$[] = []
    const dynamicViews$: PostgresDynamicQueryViewPayload$[] = []
    dynamicViewPhysicalType$.predefined_values = postgresDynamicViewValues$(
        root$,
        schemaName$,
        dynamicViewPhysicalType$,
        context$,
        activeDynamicViews$,
        dynamicViews$,
        queryViewSources$,
        adminSiteGuid$,
        resolvePredefinedSqlValue$,
        accountingProjection$.queryMetaByTypeId$,
    )
    const registerQueryTypesList$ = registerQueryTypes$(context$, accountingProjection$.queryMetaByTypeId$)
    const registerFunctions$ = compileRegisterBaseFunctions$(schemaName$, registerQueryTypesList$)
    const registerFunctionBySignature$ = new Map<string, string>()
    for (const function$ of registerFunctions$) {
        registerFunctionBySignature$.set(function$.signature, function$.sql)
    }
    for (const view$ of dynamicViews$) for (const function$ of view$.register_functions ?? []) {
        const existing$ = registerFunctionBySignature$.get(function$.signature)
        if (existing$ && existing$ !== function$.sql) {
            throw new Error(`Register operation overload ${function$.signature} has conflicting conditions or periodicity`)
        }
        registerFunctionBySignature$.set(function$.signature, function$.sql)
    }

    const printTemplates$ = Object.values(root$.children).flatMap(type$ => type$.prototype instanceof md_template ? [type$]
        : Object.values(type$.children ?? {}).filter(child$ => child$.prototype instanceof md_template)).flatMap(type$ =>
        postgresTypeSites$(type$, adminSiteGuid$, false).map(site$ => ({site: site$, code: metadataCode$(type$),
            owner_code: type$.parent_$?.prototype instanceof md_persistent || type$.parent_$?.prototype instanceof md_report
                ? metadataCode$(type$.parent_$)
                : (type$ as typeof md_template).read_type$?.code$ ?? null})))
    const reportTypes$ = Object.values(root$.children).filter(type$ => type$.prototype instanceof md_report)
    const metadataByName$ = new Map<string, Md_root>()
    for (const child$ of Object.values(root$.children)) {
        metadataByName$.set(metadataTypeName$(child$), child$)
    }
    const enrichReportFields$ = (fields$: readonly any[], querySql$: string) => {
        // SKV-10: Resolve field metadata (valueTypeHexId / isUnion / isEmbedded) from:
        // 1) Explicit origin (sourceTypeId + sourceField) from compiler/describe metadata,
        // 2) Alias-qualified SELECT projections & FROM/JOIN table bindings (including register virtual table helpers),
        // 3) Unambiguous fallback against primary FROM/JOIN tables (only when column owner is unambiguous).
        const aliasToOwner$ = new Map<string, Md_root>()
        const candidateOwners$: Md_root[] = []
        const registerBaseName$ = (rawTbl$: string): Md_root | undefined => {
            const direct$ = metadataByName$.get(rawTbl$)
            if (direct$) return direct$
            const baseName$ = rawTbl$.split("$")[0]
            return baseName$ ? metadataByName$.get(baseName$) : undefined
        }
        const tblAliasRegex$ = /\b(?:FROM|JOIN)\s+(?:[a-z_][a-z0-9_$]*\.)?"?([a-z_][a-z0-9_$]*)"?(?:\s+(?:AS\s+)?(?!(?:ON|WHERE|LEFT|RIGHT|INNER|OUTER|CROSS|FULL|JOIN|GROUP|ORDER|HAVING|LIMIT|UNION|EXCEPT|INTERSECT|WINDOW|FETCH)\b)"?([a-z_][a-z0-9_$]*)"?)?/gi
        for (const m$ of querySql$.matchAll(tblAliasRegex$)) {
            const tblName$ = m$[1]
            const aliasName$ = m$[2] || tblName$
            const owner$ = registerBaseName$(tblName$)
            if (owner$) {
                aliasToOwner$.set(aliasName$.toLowerCase(), owner$)
                aliasToOwner$.set(tblName$.toLowerCase(), owner$)
                if (!candidateOwners$.includes(owner$)) candidateOwners$.push(owner$)
            }
        }
        // Parse outer SELECT projection list to map output alias -> { ownerAlias?, sourceCol }
        const projectionMap$ = new Map<string, {ownerAlias?: string; sourceCol: string}>()
        const selectMatch$ = /\bSELECT\b(?:\s+DISTINCT)?\s+([\s\S]*?)\bFROM\b/i.exec(querySql$)
        if (selectMatch$) {
            const selectList$ = selectMatch$[1]
            let depth$ = 0
            let inStr$: string | null = null
            const items$: string[] = []
            let start$ = 0
            for (let i = 0; i < selectList$.length; i++) {
                const ch = selectList$[i]
                if (inStr$) { if (ch === inStr$) inStr$ = null; continue }
                if (ch === "'" || ch === '"') { inStr$ = ch; continue }
                if (ch === "(") depth$++
                else if (ch === ")") depth$ = Math.max(0, depth$ - 1)
                else if (ch === "," && depth$ === 0) {
                    items$.push(selectList$.slice(start$, i).trim())
                    start$ = i + 1
                }
            }
            const tail$ = selectList$.slice(start$).trim()
            if (tail$) items$.push(tail$)
            for (const item$ of items$) {
                const qm$ = /^"?([a-z_][a-z0-9_$]*)"?\s*\.\s*"?([a-z_][a-z0-9_$]*)"?(?:\s+AS\s+"?([a-z_][a-z0-9_$]*)"?|\s+"?([a-z_][a-z0-9_$]*)"?)?$/i.exec(item$)
                if (qm$) {
                    const outAlias$ = (qm$[3] || qm$[4] || qm$[2]).toLowerCase()
                    projectionMap$.set(outAlias$, {ownerAlias: qm$[1].toLowerCase(), sourceCol: qm$[2]})
                    continue
                }
                const sm$ = /^"?([a-z_][a-z0-9_$]*)"?(?:\s+AS\s+"?([a-z_][a-z0-9_$]*)"?|\s+"?([a-z_][a-z0-9_$]*)"?)?$/i.exec(item$)
                if (sm$) {
                    const outAlias$ = (sm$[2] || sm$[3] || sm$[1]).toLowerCase()
                    projectionMap$.set(outAlias$, {sourceCol: sm$[1]})
                }
            }
        }
        return fields$.map(f => {
            const out = {...f}
            let attr$: attr_field | undefined
            let resolvedOwner$: Md_root | undefined
            let resolvedCol$: string | undefined
            // Tier 1: Exact origin metadata
            if (out.origin?.sourceTypeId && out.origin?.sourceField) {
                const ownerMd$ = metadataTypeByPostgresId$.get(String(out.origin.sourceTypeId))
                const hit$ = ownerMd$?.fields_$?.[String(out.origin.sourceField) as keyof typeof ownerMd$.fields_$] as attr_field | undefined
                if (hit$) {
                    attr$ = hit$
                    resolvedOwner$ = ownerMd$
                    resolvedCol$ = String(out.origin.sourceField)
                }
            }
            // Tier 2: Alias-qualified SELECT projection resolution
            if (!attr$) {
                const colKey$ = String(out.field ?? out.dataPath ?? "").toLowerCase()
                const proj$ = projectionMap$.get(colKey$)
                if (proj$) {
                    if (proj$.ownerAlias) {
                        const owner$ = aliasToOwner$.get(proj$.ownerAlias)
                        const hit$ = owner$?.fields_$?.[proj$.sourceCol as keyof typeof owner$.fields_$] as attr_field | undefined
                        if (hit$) {
                            attr$ = hit$
                            resolvedOwner$ = owner$
                            resolvedCol$ = proj$.sourceCol
                        }
                    } else if (candidateOwners$.length > 0) {
                        const hits$ = candidateOwners$
                            .map(owner$ => ({owner$, hit$: owner$.fields_$?.[proj$.sourceCol as keyof typeof owner$.fields_$] as attr_field | undefined}))
                            .filter((x): x is {owner$: Md_root; hit$: attr_field} => Boolean(x.hit$))
                        if (hits$.length === 1) {
                            attr$ = hits$[0].hit$
                            resolvedOwner$ = hits$[0].owner$
                            resolvedCol$ = proj$.sourceCol
                        }
                    }
                }
            }
            // Tier 3: Last-resort fallback against primary FROM/JOIN tables (preferring unambiguous or primary table)
            if (!attr$ && candidateOwners$.length > 0) {
                const colName = String(out.field ?? out.dataPath ?? "")
                for (const owner$ of candidateOwners$) {
                    const hit$ = owner$.fields_$?.[colName as keyof typeof owner$.fields_$] as attr_field | undefined
                    if (hit$) {
                        attr$ = hit$
                        resolvedOwner$ = owner$
                        resolvedCol$ = colName
                        break
                    }
                }
            }
            if (attr$) {
                if (!out.origin && resolvedOwner$ && resolvedCol$) {
                    out.origin = {sourceTypeId: physicalTypeId$(resolvedOwner$), sourceField: resolvedCol$}
                }
                const vt$ = attr$.value_type$ as Md_root | null | undefined
                const isUnion$ = attr$ instanceof attr_ref_union || attr$ instanceof attr_scalar_ref_union
                    || !!(vt$ && vt$.prototype instanceof md_union)
                const isEmbedded$ = attr$ instanceof attr_memory || !!(vt$ && vt$.prototype instanceof md_memory_object)
                const isRef$ = !isUnion$ && !isEmbedded$ && (attr$ instanceof attr_ref || attr$ instanceof attr_standard)
                    && !!(vt$ && vt$.prototype instanceof md_persistent)
                out.valueRole = out.valueRole ?? (
                    isUnion$ ? (attr$ instanceof attr_scalar_ref_union ? "attr_scalar_ref_union" : "attr_ref_union")
                    : isEmbedded$ ? "attr_memory"
                    : isRef$ ? (attr$ instanceof attr_standard ? "attr_standard" : "attr_ref")
                    : "attr_scalar"
                )
                if (isUnion$) {
                    out.isUnion = true
                    out.expandable = false
                }
                if (isEmbedded$) {
                    out.isEmbedded = true
                    out.expandable = false
                }
                if (isRef$ && vt$) {
                    out.valueTypeId = metadataCode$(vt$)
                    out.valueTypeHexId = physicalTypeId$(vt$)
                    out.scalarKind = "ref"
                    out.kind = "ref"
                    out.expandable = true
                } else {
                    out.expandable = false
                }
            }
            return out
        })
    }
    const resolveReportSchemaSource$ = (report$: typeof md_report, reportCode: string, reportName?: string) => {
        if (report$.schema$) {
            const fromSchema$ = normalizeReportSchema$(report$.schema$, reportCode, reportName)
            if (fromSchema$.queryText.trim()) return report$.schema$
        }
        return report$.build_schema$?.() ?? report$.schema$ ?? {}
    }
    const reportsPayload$ = reportTypes$
        .flatMap(type$ => {
            const report$ = type$ as typeof md_report
            const reportCode$ = metadataTypeName$(report$)
            const reportName$ = report$.description$ || reportCode$
            const specData$ = resolveReportSchemaSource$(report$, reportCode$, reportName$) as Record<string, unknown>
            const sites$ = postgresTypeSites$(report$, adminSiteGuid$, true)
            const rawQuerySql$ = String(specData$.queryText ?? specData$.querySql ?? (specData$ instanceof Object ? normalizeReportSchema$(specData$, reportCode$, reportName$).queryText : ""))
            if (!rawQuerySql$.trim()) return []
            const compileQuery$ = (lang$: "sql" | "onec", qSql$: string, params$: readonly {name: string; scalarKind?: string; typeId?: string; typeName?: string; domain?: string; isArray?: boolean; required?: boolean}[]) => {
                if (lang$ !== "onec") return { sql: qSql$ }
                const resolveParamType$ = (p: {scalarKind?: string; typeId?: string; typeName?: string; domain?: string}) => {
                    if (typeof p.typeId === "string" && p.typeId) {
                        const found$ = typeById$.get(p.typeId)
                        return {
                            typeId: p.typeId,
                            typeName: (typeof p.typeName === "string" && p.typeName) || found$?.new_name || (typeof p.domain === "string" && p.domain) || "sys_timestamp",
                            ...(found$?.typ === "md_shared_scalar" ? {typeSchema: "app"} : {}),
                        }
                    }
                    const named$ = (typeof p.typeName === "string" && p.typeName.trim()) || (typeof p.domain === "string" && p.domain.trim()) || ""
                    if (named$) {
                        for (const candidate$ of typeById$.values()) {
                            if (candidate$.new_name === named$) {
                                return {
                                    typeId: candidate$.id,
                                    typeName: candidate$.new_name,
                                    ...(candidate$.typ === "md_shared_scalar" ? {typeSchema: "app"} : {}),
                                }
                            }
                        }
                    }
                    const fallbackType$: Md_root =
                        p.scalarKind === "string" ? sys_string100
                        : p.scalarKind === "decimal" ? sys_number
                        : p.scalarKind === "integer" ? sys_integer
                        : p.scalarKind === "boolean" ? sys_bool
                        : p.scalarKind === "date" ? sys_data_time
                        : p.scalarKind === "ref" ? sys_any_ref
                        : sys_timestamp
                    const fallbackId$ = physicalTypeId$(fallbackType$)
                    const found$ = typeById$.get(fallbackId$)
                    return {
                        typeId: fallbackId$,
                        typeName: named$ || found$?.new_name || fallbackType$.name,
                        ...(found$?.typ === "md_shared_scalar" ? {typeSchema: "app"} : {}),
                    }
                }
                const paramDefs$ = params$.map(p => ({
                    name: String(p.name ?? ""),
                    ...resolveParamType$(p),
                    ...(p.isArray === true ? {isList: true} : {}),
                    required: p.required === true,
                }))
                const compiled$ = compileRegisterQuery$(qSql$, schemaName$, paramDefs$, registerQueryTypesList$, false, "report")
                for (const fn$ of compiled$.functions) {
                    const existing$ = registerFunctionBySignature$.get(fn$.signature)
                    if (existing$ && existing$ !== fn$.sql) {
                        throw new Error(`SKD register operation overload ${fn$.signature} has conflicting SQL`)
                    }
                    if (!existing$) {
                        registerFunctionBySignature$.set(fn$.signature, fn$.sql)
                        registerFunctions$.push(fn$)
                    }
                }
                return {
                    sql: compiled$.query,
                    ...(compiled$.movementQuery ? { movementSourceSql: compiled$.movementQuery } : {}),
                }
            }
            const templateCodes$ = new Map<string, number>()
            for (const [key$, template$] of Object.entries(report$.templates_$)) {
                const code$ = metadataCode$(template$)
                templateCodes$.set(metadataTypeName$(template$), code$)
                templateCodes$.set(key$.replace(/\$$/, ""), code$)
            }
            for (const child$ of Object.values(report$.children ?? {})) {
                if (child$.prototype instanceof md_template) templateCodes$.set(metadataTypeName$(child$), metadataCode$(child$))
            }
            const published$ = compileReportForPublication$(specData$, {
                templateCodes: templateCodes$,
                reportCode: reportCode$,
                reportName: reportName$,
                compileQuery: compileQuery$,
            })
            const enrichedFields$ = enrichReportFields$(published$.public_fields, published$.query_sql)
            const reportTypeCode$ = metadataCode$(report$)
            const composeHook$ = typeof report$.on_compose_result$ === "string" && report$.on_compose_result$.trim()
                ? report$.on_compose_result$.trim()
                : null
            if (composeHook$ && !/^(?!a_)[a-z_][a-z0-9_$]{0,62}$/.test(composeHook$))
                throw new Error("Invalid report composition hook for " + reportCode$)
            return sites$.map(site$ => ({
                site: site$,
                report_code: published$.report_code,
                type_code: reportTypeCode$,
                report_name: published$.report_name,
                query_sql: published$.query_sql,
                public_fields: enrichedFields$,
                parameters: published$.parameters,
                fixed_settings: published$.fixed_settings,
                drilldown_targets: [],
                templates: published$.templates,
                template_defs: published$.template_defs,
                row_limit: published$.row_limit,
                ttl_seconds: published$.ttl_seconds,
                enabled: published$.enabled,
                variants: published$.variants,
                default_settings: {
                    ...(published$.default_settings as Record<string, unknown>),
                    ...(composeHook$ ? {onComposeResultHook: composeHook$} : {}),
                },
                hidden_fields: published$.hidden_fields,
                schema_hash: published$.schema_hash,
            }))
        })
    const commands$ = configurationCommands$(root$)
    for (const command$ of commands$) validateCommand$(command$)
    const commandSites$ = commands$.flatMap(command$ =>
        postgresTypeSites$(command$, adminSiteGuid$, false).filter(site$ => {
            const hasType$ = (type$: Md_root) => type$.code$ < 0 || isConfigurationApplicationUser$(type$,root$) ||
                postgresTypeSites$(type$, adminSiteGuid$, false).includes(site$)
            return commandSiteDependencies$(command$, command$.parent_$ === root$ ? undefined : command$.parent_$ ?? undefined, hasType$, trigger$ => {
                const sites$ = postgresTypeSites$(trigger$, adminSiteGuid$, false)
                return (!sites$.length || sites$.includes(site$)) && !!trigger$.in_type$ && hasType$(trigger$.in_type$) &&
                    !!trigger$.out_type$ && hasType$(trigger$.out_type$)
            })
        }).map(site$ => ({site: site$, code: metadataCode$(command$), modifies_data: !!command$.modifies_data$})))
    const dynamicQueryValueRoles$: PostgresDynamicQueryValueRolePayload$[] = []
    const dynamicQueryValueRoleByKey$ = new Map<string, Attr_field>()
    for (const physicalType$ of typeById$.values()) {
        if (!/^(?:[0-9a-f]{4}|1[0-9a-f]{4})$/.test(physicalType$.id)) continue
        const metadataType$ = metadataTypeByPostgresId$.get(physicalType$.id)
        if (!metadataType$) {
            throw new Error(`Public PostgreSQL type ${physicalType$.id} has no materialized metadata source`)
        }
        for (const isArray$ of [false, true]) {
            const valueRole$ = dynamicQueryValueRole$(metadataType$, physicalType$, isArray$)
            if (!valueRole$) continue
            const valueRoleCode$ = metadataCode$(valueRole$)
            if (valueRoleCode$ >= 0) {
                throw new Error(`${metadataTypeName$(valueRole$)} must have a system metadata code`)
            }
            const key$ = dynamicQueryValueRoleKey$(physicalType$.id, isArray$)
            if (dynamicQueryValueRoleByKey$.has(key$)) {
                throw new Error(`Duplicate Dynamic View value-role capability ${key$}`)
            }
            dynamicQueryValueRoleByKey$.set(key$, valueRole$)
            dynamicQueryValueRoles$.push({
                value_type_id: physicalType$.id,
                is_array: isArray$,
                value_role_code: valueRoleCode$,
                field_typ: dynamicQueryFieldKind$(valueRole$),
            })
        }
    }
    return {
        payload$: {
            schema_name: schemaName$,
            exchange_application_types: exchange_plan_bindings.length ? [...application$].flatMap(t$ =>
                mainTypeByToken$.get(t$)?.t_typ === "t" && t$.code$ > 0 ? [physicalTypeId$(t$)] : []).sort() : [],
            exchange_plan_bindings: exchange_plan_bindings.map(plan$ => ({...plan$, content: plan$.content.map(entry$ => ({
                ...entry$, ...exchangeStorage$(typeById$.get(plan$.plan_type_id)!.new_name, entry$, physicalTypes$),
            }))})),
            exchange_operations: triggers$.custom$.flatMap(t$ => t$.exchange$ ? [{
                id: t$.code$, procedure: t$.procedureName$, operation: t$.exchange$, sites: t$.sites$,
                input_id: t$.inputTypeId$, output_id: t$.outputTypeId$,
            }] : []),
            types: physicalTypes$,
            numerators,
            sites: configurationSites$,
            ...(printTemplates$.length ? {print_templates: printTemplates$} : {}),
            ...(reportsPayload$.length ? {reports: reportsPayload$} : {}),
            ...(commandSites$.length ? {capability_commands: commandSites$} : {}),
            active_dynamic_views: activeDynamicViews$,
            dynamic_views: dynamicViews$,
            register_functions: registerFunctions$,
            dynamic_query_value_roles: dynamicQueryValueRoles$,
            triggers: triggers$.procedures$,
            rls_policies: triggers$.rlsPolicies$,
            configuration_saved: triggers$.configurationSaved$,
            configuration_pre_policies: triggers$.configurationPrePolicies$,
            accounting_bindings: accountingProjection$.bindings$,
            trigger_dispatch_sql: postgresTriggerDispatchSql$(schemaName$, physicalTypes$, triggers$) +
                "\n\n" + postgresBlobStorageSql$(metadataTypes$) +
                "\n\n" + postgresViewFieldMetadataSql$(schemaName$, context$) +
                "\n\n" + postgresCharacteristicBindingsSql$(schemaName$, context$),
        },
        dynamicQueryValueRoleByKey$,
        registerQueryTypes$: registerQueryTypesList$,
    }
}

type ResolvedPostgresDynamicQueryField$ = PostgresDynamicQueryFieldResponse$ & {
    readonly value_type$: Md_root
    readonly source_type$?: Md_root
    readonly source_field$?: attr_field
    readonly value_role$?: Attr_field
}

type ResolvedPostgresDynamicQueryView$ = {
    readonly source$: PostgresDynamicViewSource$
    readonly fields$: readonly ResolvedPostgresDynamicQueryField$[]
}

type ExistingDynamicViewField$ = {
    readonly name$: string
    readonly json$: Record<string, unknown>
}

function responseRecord$(value$: unknown): value$ is Record<string, unknown> {
    return !!value$ && typeof value$ === "object" && !Array.isArray(value$)
}

function metadataTypeFromPostgresId$(typeId$: string, root$: Md_root) {
    if (!/^(?:[0-9a-f]{4}|1[0-9a-f]{4})$/.test(typeId$)) {
        throw new Error(`PostgreSQL returned invalid public platform type id ${JSON.stringify(typeId$)}`)
    }
    const typeHex$ = typeId$.slice(-4)
    const queue$: Md_root[] = root$ === md_root ? [md_root] : [root$, md_root]
    const visited$ = new Set<Md_root>()
    let result$: Md_root | undefined
    for (let index$ = 0; index$ < queue$.length; index$++) {
        const candidate$ = queue$[index$]
        if (visited$.has(candidate$)) continue
        visited$.add(candidate$)
        queue$.push(...Object.values(candidate$.children ?? {}))
        const code$ = Number(candidate$.code$)
        if (!Number.isInteger(code$) || code$ === 0 || metadataTypeHex$(code$) !== typeHex$) continue
        if (result$ && result$ !== candidate$) {
            throw new Error(`PostgreSQL type id ${typeId$} resolves to more than one metadata type`)
        }
        result$ = candidate$
    }
    if (!result$) throw new Error(`PostgreSQL type id ${typeId$} has no materialized metadata type`)
    return result$
}

function metadataFieldByName$(type$: Md_root, name$: string) {
    return valuesIncludingInherited(type$.fields_$ ?? {}).find(field$ => field$.name$ === name$)
}

function dynamicQueryValueRoleKey$(valueTypeId$: string, isArray$: boolean) {
    return `${valueTypeId$}:${isArray$ ? "array" : "scalar"}`
}

function dynamicQueryValueRole$(
    valueType$: Md_root,
    physicalType$: MutablePostgresTypePayload$,
    isArray$: boolean,
): Attr_field | undefined {
    if (physicalType$.t_typ === "d") {
        if (valueType$ === sys_any_type_id) return isArray$ ? attr_type_list : attr_type
        return isArray$ ? attr_scalar_list : attr_scalar
    }
    if (physicalType$.t_typ === "f") return isArray$ ? attr_ref_list : attr_ref
    if (physicalType$.t_typ === "u" && physicalType$.typ === "md_ref_union") {
        return isArray$ ? attr_ref_union_list : attr_ref_union
    }
    if (physicalType$.t_typ === "c" && physicalType$.typ === "md_scalar_ref_union") {
        return isArray$ ? attr_scalar_ref_union_list : attr_scalar_ref_union
    }
    if ((physicalType$.t_typ === "c" || physicalType$.t_typ === "s") &&
        physicalType$.typ === "md_memory_object") {
        return isArray$ ? attr_table : attr_memory
    }
    if (physicalType$.t_typ === "t" && !isArray$) return attr_persistent
    return undefined
}

function dynamicQueryFieldKind$(valueRole$: Attr_field): "a" | "e" | "t" | "q" {
    if (valueRole$ === attr_type) return "q"
    if (valueRole$.prototype instanceof attr_collection) return "t"
    if (valueRole$ === attr_memory || valueRole$ === attr_persistent) return "e"
    return "a"
}

function resolvedDynamicQueryViews$(
    response$: PostgresSaveResponse$,
    sources$: readonly PostgresDynamicViewSource$[],
    root$: Md_root,
    dynamicQueryValueRoleByKey$: ReadonlyMap<string, Attr_field>,
): ResolvedPostgresDynamicQueryView$[] {
    const rawViews$: unknown = response$.dynamic_views
    if (!Array.isArray(rawViews$)) throw new Error("Save to PG returned no custom-query View shapes")
    if (rawViews$.length !== sources$.length) {
        throw new Error(
            `Save to PG returned ${rawViews$.length} custom-query View shapes for ${sources$.length} published Views`,
        )
    }

    const sourceByRef$ = new Map(sources$.map(source$ => [source$.ref$, source$]))
    const seenRefs$ = new Set<string>()
    const resolved$: ResolvedPostgresDynamicQueryView$[] = []
    for (const rawView$ of rawViews$) {
        if (!responseRecord$(rawView$) || typeof rawView$.ref !== "string" ||
            typeof rawView$.view_name !== "string" || !Array.isArray(rawView$.fields)) {
            throw new Error("Save to PG returned a malformed custom-query View shape")
        }
        const source$ = sourceByRef$.get(rawView$.ref)
        if (!source$ || source$.view_name$ !== rawView$.view_name) {
            throw new Error(`Save to PG returned an unknown custom-query View ${rawView$.view_name}`)
        }
        if (seenRefs$.has(rawView$.ref)) {
            throw new Error(`Save to PG returned duplicate custom-query View ${rawView$.view_name}`)
        }
        seenRefs$.add(rawView$.ref)

        const seenNames$ = new Set<string>()
        const fields$: ResolvedPostgresDynamicQueryField$[] = []
        for (let index$ = 0; index$ < rawView$.fields.length; index$++) {
            const rawField$ = rawView$.fields[index$]
            const rawSourceTypeId$ = responseRecord$(rawField$) ? rawField$.source_type_id : undefined
            const rawSourceField$ = responseRecord$(rawField$) ? rawField$.source_field : undefined
            if (!responseRecord$(rawField$) || rawField$.ordinal !== index$ + 1 ||
                typeof rawField$.name !== "string" || !/^[a-z][a-z0-9_]*\$$/.test(rawField$.name) ||
                rawField$.name.length > 60 || !Number.isSafeInteger(rawField$.type_oid) ||
                Number(rawField$.type_oid) <= 0 || Number(rawField$.type_oid) > 0xffffffff ||
                typeof rawField$.type_id !== "string" || typeof rawField$.is_array !== "boolean" ||
                (rawSourceTypeId$ === undefined) !== (rawSourceField$ === undefined) ||
                rawSourceTypeId$ !== undefined &&
                    (typeof rawSourceTypeId$ !== "string" || typeof rawSourceField$ !== "string")) {
                throw new Error(`Save to PG returned malformed field ${index$ + 1} for ${rawView$.view_name}`)
            }
            if (seenNames$.has(rawField$.name)) {
                throw new Error(`Save to PG returned duplicate field ${rawView$.view_name}.${rawField$.name}`)
            }
            seenNames$.add(rawField$.name)
            const valueType$ = metadataTypeFromPostgresId$(rawField$.type_id, root$)
            let sourceType$: Md_root | undefined
            let sourceField$: attr_field | undefined
            let valueRole$: Attr_field | undefined
            if (typeof rawSourceTypeId$ === "string" && typeof rawSourceField$ === "string") {
                sourceType$ = metadataTypeFromPostgresId$(rawSourceTypeId$, root$)
                sourceField$ = metadataFieldByName$(sourceType$, rawSourceField$)
                if (!sourceField$ || isRuntimeOnlyField$(sourceField$)) {
                    throw new Error(
                        `Custom-query source ${metadataTypeName$(sourceType$)}.${rawSourceField$} is not a published metadata field`,
                    )
                }
                const sourceValueType$ = normalizedFieldValueType$(sourceField$)
                if (sourceValueType$ !== valueType$ || (sourceField$ instanceof attr_collection) !== rawField$.is_array) {
                    throw new Error(
                        `Custom-query source ${metadataTypeName$(sourceType$)}.${sourceField$.name$} does not match result ` +
                        `${rawField$.name} (${rawField$.type_id}${rawField$.is_array ? "[]" : ""})`,
                    )
                }
            } else {
                valueRole$ = dynamicQueryValueRoleByKey$.get(
                    dynamicQueryValueRoleKey$(rawField$.type_id, rawField$.is_array),
                )
                if (!valueRole$) {
                    throw new Error(
                        `Custom-query result type ${metadataTypeName$(valueType$)} has no published ` +
                        `${rawField$.is_array ? "array" : "scalar"} value-role capability`,
                    )
                }
            }
            fields$.push({
                ordinal: rawField$.ordinal,
                name: rawField$.name,
                type_oid: Number(rawField$.type_oid),
                type_id: rawField$.type_id,
                is_array: rawField$.is_array,
                source_type_id: typeof rawSourceTypeId$ === "string" ? rawSourceTypeId$ : undefined,
                source_field: typeof rawSourceField$ === "string" ? rawSourceField$ : undefined,
                value_type$: valueType$,
                source_type$: sourceType$,
                source_field$: sourceField$,
                value_role$: valueRole$,
            })
        }
        if (!fields$.length) throw new Error(`Save to PG returned no fields for ${rawView$.view_name}`)
        resolved$.push({source$: source$, fields$: fields$})
    }
    return resolved$
}

function existingDynamicViewFields$(view$: md_dynamic_view) {
    const result$: ExistingDynamicViewField$[] = []
    const seenNames$ = new Set<string>()
    for (const row$ of view$.fields$?.iterate(true) ?? []) {
        const field$ = row$.field$
        if (!field$ || typeof field$.field$ !== "string" || !field$.field$) continue
        if (seenNames$.has(field$.field$)) {
            throw new Error(`Dynamic View fields$ contains duplicate field ${field$.field$}`)
        }
        seenNames$.add(field$.field$)
        const json$ = row$.toJSON()
        if (!responseRecord$(json$)) throw new Error(`Dynamic View field ${field$.field$} is not serializable`)
        result$.push({name$: field$.field$, json$: json$})
    }
    return result$
}

function dynamicViewFieldsMatch$(
    view$: md_dynamic_view,
    fields$: readonly ResolvedPostgresDynamicQueryField$[],
) {
    const rows$ = [...(view$.fields$?.iterate(true) ?? [])]
    if (rows$.length !== fields$.length) return false
    for (let index$ = 0; index$ < rows$.length; index$++) {
        const row$ = rows$[index$]
        const expected$ = fields$[index$]
        if (row$.parentRow || !row$.children.isEmpty()) return false
        const field$ = row$.field$
        if (!field$ || field$.field$ !== expected$.name || field$.data_path$) return false
        if (expected$.source_field$ && expected$.source_type$) {
            const expectedSourceType$ = expected$.source_type$ === view$.main_table$ ? null : expected$.source_type$
            const expectedSourceField$ = expected$.source_field$.name$ === expected$.name ? "" : expected$.source_field$.name$
            if (field$.source_type$ !== expectedSourceType$ || field$.source_field$ !== expectedSourceField$ ||
                field$.value_role$ || field$.value_type$) return false
        } else if (field$.source_type$ || field$.source_field$ ||
            field$.value_role$ !== expected$.value_role$ || field$.value_type$ !== expected$.value_type$) {
            return false
        }
    }
    return true
}

function synchronizedDynamicView$(
    source$: PostgresDynamicViewSource$,
    postgresFields$: readonly ResolvedPostgresDynamicQueryField$[],
    root$: Md_root,
): md_dynamic_view | undefined {
    const existingFields$ = existingDynamicViewFields$(source$.target$)
    const existingByName$ = new Map(existingFields$.map(field$ => [field$.name$, field$]))
    const selectedFields$ = source$.target$.auto_fill_enabled_$
        ? postgresFields$
        : postgresFields$.filter(field$ => existingByName$.has(field$.name))
    if (dynamicViewFieldsMatch$(source$.target$, selectedFields$)) return

    const fieldRows$ = selectedFields$.map(field$ => {
        const existing$ = existingByName$.get(field$.name)
        const rowJson$: Record<string, unknown> = existing$ ? {...existing$.json$} : {}
        const existingFieldJson$ = responseRecord$(rowJson$.field$) ? rowJson$.field$ : {}
        const fieldJson$: Record<string, unknown> = {...existingFieldJson$}
        fieldJson$.field$ = field$.name
        delete fieldJson$.data_path$
        delete fieldJson$.source_type$
        delete fieldJson$.source_field$
        delete fieldJson$.value_role$
        delete fieldJson$.value_type$
        if (field$.source_field$ && field$.source_type$) {
            if (field$.source_type$ !== source$.target$.main_table$) {
                fieldJson$.source_type$ = metadataCode$(field$.source_type$)
            }
            if (field$.source_field$.name$ !== field$.name) fieldJson$.source_field$ = field$.source_field$.name$
        } else {
            if (!field$.value_role$) throw new Error(`Custom-query result field ${field$.name} has no value role`)
            fieldJson$.value_role$ = metadataCode$(field$.value_role$)
            fieldJson$.value_type$ = metadataCode$(field$.value_type$)
        }
        rowJson$.field$ = fieldJson$
        delete rowJson$._r
        return rowJson$
    })
    const viewJson$ = source$.target$.toJSON()
    if (!responseRecord$(viewJson$)) throw new Error(`${source$.view_name$} is not serializable`)
    viewJson$.fields$ = fieldRows$
    return md_dynamic_view.adjust_value$(viewJson$, root$)
}

function dynamicViewSourceUpdates$(
    response$: PostgresSaveResponse$,
    sources$: readonly PostgresDynamicViewSource$[],
    root$: Md_root,
    dynamicQueryValueRoleByKey$: ReadonlyMap<string, Attr_field>,
) {
    const updates$: DynamicViewInitializerSourceUpdate$[] = []
    for (const resolved$ of resolvedDynamicQueryViews$(
        response$,
        sources$,
        root$,
        dynamicQueryValueRoleByKey$,
    )) {
        const next$ = synchronizedDynamicView$(resolved$.source$, resolved$.fields$, root$)
        if (!next$) continue
        updates$.push({
            form$: resolved$.source$.form$,
            field_name$: resolved$.source$.field$.name$,
            next$: next$,
        })
    }
    return updates$
}

export class ConfigurationSaveError$ extends Error {
    readonly publication_outcome$: string
    constructor(message$: string, outcome$: string) { super(message$); this.publication_outcome$ = outcome$ }
}

export async function saveConfigurationToPg(root$: Md_root, schema$: string, options$?:
    | {firstPublicationOnly$: boolean; firstStartRun$?: string; preserveSources$?: never}
    | {firstPublicationOnly$: boolean; firstStartRun$?: never; preserveSources$: true}
): Promise<PostgresSaveResponse$> {
    if (!__IS_DEV__) throw new Error("Save to PostgreSQL is available only in development mode")
    const queryViewSources$: PostgresDynamicViewSource$[] = []
    const build$ = buildPostgresConfigurationPayload$(root$, schema$, queryViewSources$)
    const query$ = options$?.firstPublicationOnly$ ? "?first_publication_only=1" + (options$.firstStartRun$ ? "&first_start_run=" + encodeURIComponent(options$.firstStartRun$) : "") : ""
    const response$ = await fetchPost<PostgresSaveResponse$>("dba/conf-save" + query$, build$.payload$) as PostgresSaveResponse$
    console_log(response$)
    if (!response$.ok) {
        const errors$ = response$.msg?.filter(message$ => message$.startsWith("e:"))
        const details$ = errors$?.length
            ? errors$.join("\n")
            : response$.er || "Unknown PostgreSQL save error"
        throw new ConfigurationSaveError$(details$, response$.publication_outcome ?? "commit_unknown")
    }
    if (options$?.firstPublicationOnly$ && !["committed", "committed_snapshot_failed"].includes(response$.publication_outcome ?? "")) {
        throw new ConfigurationSaveError$("Publication outcome is unconfirmed. Do not repeat first publication automatically.", "commit_unknown")
    }
    // Clone setup and installed configurations must leave their form sources untouched.
    if (options$?.preserveSources$) return response$
    let updates$: ReturnType<typeof dynamicViewSourceUpdates$>
    try {
        updates$ = dynamicViewSourceUpdates$(
        response$,
        queryViewSources$,
        root$,
        build$.dynamicQueryValueRoleByKey$,
    )
        if (updates$.length) await saveDynamicViewInitializersToTs$(updates$)
    } catch (error$) {
            let acknowledgement$=""
            if (response$.publication_evidence_id) {
                try { await publicationSourceResult$(response$,"committed_ts_sync_failed") }
                catch { acknowledgement$=" Source-failure acknowledgement is also unconfirmed." }
            }
            throw new ConfigurationSaveError$(
                "Configuration was saved to PostgreSQL, but synchronized Dynamic View fields could not be written to TS: " +
                (error$ instanceof Error ? error$.message : String(error$)) + acknowledgement$, "committed_ts_sync_failed",
            )
    }
    if (response$.publication_evidence_id) {
        try { await publicationSourceResult$(response$,updates$.length ? "synchronized" : "not_required") }
        catch { throw new ConfigurationSaveError$("PostgreSQL committed, but source completion could not be confirmed. Inspect evidence before continuing.","committed_source_confirmation_unknown") }
    }
    return {...response$, synchronized_dynamic_views: updates$.length}
}

/** Published field semantics for query consumers; only physical metadata attributes participate. */
function postgresViewFieldMetadataSql$(schemaName$: string, context$: PostgresPayloadContext$): string {
    const labels$: Record<string, Record<string, {title: string, type: string}>> = {};
    const formats$: Record<string, PostgresPresentationFormat$> = {};
    for (const [type$, physical$] of context$.mainTypeByToken$) {
        if (type$.prototype instanceof md_boolean || type$.prototype instanceof md_number || type$.prototype instanceof md_temporal)
            formats$[physical$.id] = postgresPresentationFormat$(type$, true)
        const fields$: Record<string, {title: string, type: string}> = {};
        for (const field$ of valuesIncludingInherited(type$.fields_$ ?? {})) {
            const published$ = physical$.attributes.find(attribute$ => attribute$.new_name === field$.name$);
            if (!published$) continue;
            fields$[String(published$.id)] = {
                title: field$.description$ || field$.name$,
                type: field$.value_type$?.description$ || field$.value_type$?.name$ || "",
            };
        }
        if (Object.keys(fields$).length) labels$[physical$.id] = fields$;
    }
    return `CREATE OR REPLACE FUNCTION a_view_field_metadata(owner_id text, field_id text)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $body$
SELECT ${sqlStringLiteral$(JSON.stringify(labels$))}::jsonb #> ARRAY[owner_id,field_id];
$body$;
REVOKE ALL ON FUNCTION ${schemaName$}.a_view_field_metadata(text,text) FROM PUBLIC,r1_runtime;

CREATE OR REPLACE FUNCTION a_view_group_format(type_id text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $body$
SELECT ${sqlStringLiteral$(JSON.stringify(formats$))}::jsonb -> type_id;
$body$;
REVOKE ALL ON FUNCTION ${schemaName$}.a_view_group_format(text) FROM PUBLIC,r1_runtime;`;
}

function postgresCharacteristicBindingsSql$(schemaName$: string, context$: PostgresPayloadContext$): string {
    const objects$: Record<string, unknown> = {}
    const definitions$: Record<string, unknown[]> = {}
    const valueTypes$: Record<string, string[]> = {}
    const registers$: Record<string, unknown[]> = {}
    const seenPlanIds$ = new Map<string, Set<number>>()
    const seenRegisterIds$ = new Map<string, Set<number>>()
    const registerContracts$ = new Map<string, {
        readonly shared$: boolean
        readonly planId$: string
        readonly objectField$: string
        readonly propertyField$: string
        readonly valueField$: string
    }>()
    for (const [owner$, table$] of context$.mainTypeByToken$) {
        // A chart's value type is declared on the chart itself, even when
        // no value register or exchange plan is configured.
        if (table$.typ === "md_characteristic_type_plan") {
            const field$ = (owner$ as typeof md_characteristic_type_plan).fields_$.type$
            if (field$ && isCharacteristicTypeField$(field$)) {
                valueTypes$[table$.id] = characteristicTypeChoices$(field$).map(type$ => {
                    const source$ = context$.mainTypeByToken$.get(type$)
                    if (!source$) throw new Error(`${table$.new_name} includes an unpublished value type`)
                    return source$.t_typ === "t" ? referenceDomainId$(type$) : source$.id
                })
            }
            continue
        }
        if (!(owner$.prototype instanceof md_catalog || owner$.prototype instanceof md_document)) continue
        const binding$ = (owner$ as typeof md_catalog | typeof md_document).characteristics_binding_$?.()
        if (!binding$) continue
        const label$ = `${metadataTypeName$(owner$)} characteristic binding`
        if (!Number.isSafeInteger(binding$.id$) || binding$.id$ <= 0) throw new Error(`${label$} requires a stable positive id`)
        const plan$ = binding$.definition_type$
        const register$ = binding$.value_register$
        const definitionsTable$ = context$.mainTypeByToken$.get(plan$)
        const registerTable$ = context$.mainTypeByToken$.get(register$)
        if (definitionsTable$?.typ !== "md_characteristic_type_plan" || registerTable$?.typ !== "md_independent_info_register") {
            throw new Error(`${label$} requires a published characteristic type plan and independent register`)
        }
        if (registerTable$.register_periodicity) {
            throw new Error(`${label$} requires a nonperiodic independent information register`)
        }
        const planIds$ = seenPlanIds$.get(definitionsTable$.id) ?? new Set<number>()
        const registerIds$ = seenRegisterIds$.get(registerTable$.id) ?? new Set<number>()
        if (planIds$.has(binding$.id$) || registerIds$.has(binding$.id$)) {
            throw new Error(`${label$} duplicates characteristic binding id ${binding$.id$}`)
        }
        planIds$.add(binding$.id$)
        registerIds$.add(binding$.id$)
        seenPlanIds$.set(definitionsTable$.id, planIds$)
        seenRegisterIds$.set(registerTable$.id, registerIds$)
        const {definition_key$: key$, register_object$: object$, register_property$: property$, register_value$: value$} = binding$
        const objectIsUnion$ = object$ instanceof attr_ref_union && !!object$.value_type$?.prototype && object$.value_type$.prototype instanceof md_ref_union
        let objectMatchesOwner$ = false
        if (objectIsUnion$) {
            const unionMembers$ = ((object$.value_type$ as typeof md_ref_union).types_$ ?? []) as readonly Md_root[]
            objectMatchesOwner$ = unionMembers$.length > 0 &&
                unionMembers$.every(member$ => member$.prototype instanceof md_catalog || member$.prototype instanceof md_document) &&
                unionMembers$.includes(owner$)
        } else {
            objectMatchesOwner$ = object$.value_type$ === owner$
        }
        if (key$ !== plan$.fields_$.ref$ || object$ === property$ || !objectMatchesOwner$ || property$.value_type$ !== plan$) {
            throw new Error(`${label$} does not connect the object and property references to their declared types`)
        }
        const typeField$ = plan$.fields_$.type$
        if (!typeField$ || !isCharacteristicTypeField$(typeField$) || typeField$.value_type$ !== value$.value_type$ ||
            !(value$ instanceof attr_scalar_ref_union)) throw new Error(`${label$} must use the plan's declared value union`)
        const publishedField$ = (field$: attr_field, type$: Md_root, target$: PostgresTypePayload$) => {
            const attribute$ = target$.attributes.find(candidate$ => candidate$.new_name === field$.name$)
            if (!attribute$ || !valuesIncludingInherited(type$.fields_$).includes(field$)) {
                throw new Error(`${label$} contains an unavailable descriptor ${field$.name$}`)
            }
            return attribute$
        }
        const objectAttribute$ = publishedField$(object$, register$, registerTable$)
        const propertyAttribute$ = publishedField$(property$, register$, registerTable$)
        const valueAttribute$ = publishedField$(value$, register$, registerTable$)
        if (objectAttribute$.typ !== "d" || propertyAttribute$.typ !== "d" || valueAttribute$.typ !== "i" ||
            registerTable$.attributes.filter(attribute$ => attribute$.typ === "d").length !== 2) {
            throw new Error(`${label$} requires exactly the object and property as dimensions and a value resource`)
        }
        const existingRegister$ = registerContracts$.get(registerTable$.id)
        if (existingRegister$) {
            if (!existingRegister$.shared$ || !objectIsUnion$ ||
                existingRegister$.planId$ !== definitionsTable$.id ||
                existingRegister$.objectField$ !== objectAttribute$.new_name ||
                existingRegister$.propertyField$ !== propertyAttribute$.new_name ||
                existingRegister$.valueField$ !== valueAttribute$.new_name) {
                throw new Error(`${label$} cannot share register ${registerTable$.new_name} with an incompatible binding`)
            }
        } else {
            registerContracts$.set(registerTable$.id, {
                shared$: objectIsUnion$,
                planId$: definitionsTable$.id,
                objectField$: objectAttribute$.new_name,
                propertyField$: propertyAttribute$.new_name,
                valueField$: valueAttribute$.new_name,
            })
        }
        const union$ = context$.typeById$.get(valueAttribute$.new_type)
        if (!union$) throw new Error(`${label$} has no published value union`)
        const members$ = Object.fromEntries(characteristicTypeChoices$(typeField$).map(type$ => {
            const source$ = context$.mainTypeByToken$.get(type$)
            if (!source$) throw new Error(`${label$} includes an unpublished value type`)
            if (source$.t_typ === "t") {
                const ownerRef$ = source$.attributes.find(attribute$ => attribute$.id === standardAttributeIds.owner$)
                const isChoice$ = type$ === binding$.choices_type$
                if (isChoice$ && (source$.typ !== "md_catalog" || ownerRef$?.new_type !== referenceDomainId$(plan$))) {
                    throw new Error(`${label$} choices must be owned by this plan`)
                }
                const refId$ = referenceDomainId$(type$)
                return [refId$, {branch: "r", type: refId$, reference_type: source$.id,
                    reference_table: source$.new_name, choice_owner: isChoice$ ? ownerRef$?.new_name : undefined}]
            }
            if (type$.prototype instanceof md_string && type$ !== (value$.value_type$ as typeof md_scalar_ref_union).type_string_$) {
                const stringType$ = type$ as typeof md_string
                if (source$.typ !== "md_string" || !union$.attributes.some(attribute$ => attribute$.new_name === "s")) {
                    throw new Error(`${label$} has no string storage for ${source$.new_name}`)
                }
                return [source$.id, {branch: "s", type: source$.id, string_domain: source$.new_name,
                    length: Math.abs(stringType$.length$), fixed: Boolean(stringType$.fixed_char$)}]
            }
            if (type$.prototype instanceof md_number && type$ !== (value$.value_type$ as typeof md_scalar_ref_union).type_number_$) {
                const numberType$ = type$ as typeof md_number
                if (source$.typ !== "md_number" || !union$.attributes.some(attribute$ => attribute$.new_name === "n")) {
                    throw new Error(`${label$} has no number storage for ${source$.new_name}`)
                }
                const bounds$ = characteristicNumberBounds$(numberType$)
                return [source$.id, {branch: "n", type: source$.id, number_domain: source$.new_name,
                    digit_count: bounds$.digit_count$, precision: bounds$.precision$,
                    min_value: bounds$.min_value$, max_value: bounds$.max_value$}]
            }
            const branch$ = union$.attributes.find(attribute$ => attribute$.new_type === source$.id)
            if (!branch$ || source$.t_typ !== "d") throw new Error(`${label$} has no applicable value branch for ${source$.new_name}`)
            return [source$.id, {branch: branch$.new_name, type: source$.id}]
        }))
        if (binding$.choices_type$ && !characteristicTypeChoices$(typeField$).includes(binding$.choices_type$)) {
            throw new Error(`${label$} choices catalog is not a member of the value union`)
        }
        let applicability$;
        if (binding$.applicability_$) {
            const {object_kind$: kind$, membership_catalog$: catalog$, membership_register$: registerSource$,
                membership_kind$: membershipKind$, membership_property$: membershipProperty$, matches$ = []} = binding$.applicability_$
            const membership$ = catalog$ ?? registerSource$
            const kindType$ = kind$.value_type$
            const kindTable$ = kindType$ && context$.mainTypeByToken$.get(kindType$)
            const membershipTable$ = context$.mainTypeByToken$.get(membership$)
            if (!(kind$ instanceof attr_ref || kind$ instanceof attr_standard) || !kindType$ || kindTable$?.typ !== "md_catalog" ||
                !membershipTable$ || membershipTable$ === registerTable$ || membershipTable$ === table$ ||
                membershipTable$.typ !== (catalog$ ? "md_catalog" : "md_independent_info_register")) {
                throw new Error(`${label$} requires a catalog kind reference and a separate membership source`)
            }
            const kindAttribute$ = publishedField$(kind$, owner$, table$)
            const kindKey$ = kindTable$.attributes.find(attribute$ => attribute$.id === standardAttributeIds.ref$)
            const memberKindAttribute$ = publishedField$(membershipKind$, membership$, membershipTable$)
            const memberPropertyAttribute$ = publishedField$(membershipProperty$, membership$, membershipTable$)
            if (!kindKey$ || kindAttribute$.new_type !== referenceDomainId$(kindType$) || memberKindAttribute$.new_type !== kindAttribute$.new_type ||
                memberPropertyAttribute$.new_type !== referenceDomainId$(plan$) ||
                new Set([kind$, ...matches$.map(match$ => match$.object_field$)]).size !== 1 + matches$.length ||
                new Set([membershipKind$, membershipProperty$, ...matches$.map(match$ => match$.membership_field$)]).size !== 2 + matches$.length) {
                throw new Error(`${label$} requires distinct and type-matched applicability fields`)
            }
            if (!catalog$ && (memberKindAttribute$.typ !== "d" || memberPropertyAttribute$.typ !== "d" ||
                membershipTable$.attributes.filter(attribute$ => attribute$.typ === "d").length !== 2 + matches$.length)) {
                throw new Error(`${label$} membership dimensions must match the declared selectors and property`)
            }
            const matchDescriptors$ = matches$.map(({object_field$: objectField$, membership_field$: memberField$, empty_matches_all$}) => {
                const actual$ = publishedField$(objectField$, owner$, table$)
                const expected$ = publishedField$(memberField$, membership$, membershipTable$)
                const type$ = objectField$.value_type$
                const target$ = type$ && context$.mainTypeByToken$.get(type$)
                const key$ = target$?.attributes.find(attribute$ => attribute$.id === standardAttributeIds.ref$)
                if (!type$ || !key$ || (target$?.typ !== "md_catalog" && target$?.typ !== "md_enum") ||
                    actual$.new_type !== referenceDomainId$(type$) || expected$.new_type !== actual$.new_type ||
                    (!catalog$ && expected$.typ !== "d")) {
                    throw new Error(`${label$} applicability field ${objectField$.name$} must match a reference to the same catalog or enumeration`)
                }
                return {object_field: actual$.new_name, object_field_id: actual$.id, membership_field: expected$.new_name,
                    value_type: target$.id, value_table: target$.new_name, value_key: key$.new_name,
                    empty_ref: (type$ as typeof md_persistent).getRef$().ref_guid_$, empty_matches_all: empty_matches_all$ === true}
            })
            applicability$ = {
                object_kind: kindAttribute$.new_name, object_kind_id: kindAttribute$.id, kind_type: kindTable$.id,
                kind_table: kindTable$.new_name, kind_key: kindKey$.new_name,
                membership_type: membershipTable$.id, membership_table: membershipTable$.new_name,
                membership_kind: memberKindAttribute$.new_name, membership_property: memberPropertyAttribute$.new_name,
                ...(matchDescriptors$.length ? {matches: matchDescriptors$} : {}),
            }
        }
        const descriptor$ = {id: binding$.id$, object_type: table$.id, plan_type: definitionsTable$.id,
            plan_table: definitionsTable$.new_name, plan_key: key$.name$, plan_type_field: typeField$.name$,
            plan_title: plan$.fields_$.description$.name$, register_type: registerTable$.id, register_table: registerTable$.new_name,
            register_object: objectAttribute$.new_name, register_property: propertyAttribute$.new_name,
            register_value: valueAttribute$.new_name, members: members$, applicability: applicability$}
        objects$[table$.id] = descriptor$
        ;(definitions$[definitionsTable$.id] ??= []).push(descriptor$)
        ;(registers$[registerTable$.id] ??= []).push(descriptor$)
    }
    const compactMap$ = (entries$: Record<string, unknown[]>) => Object.fromEntries(
        Object.entries(entries$).map(([key$, list$]) => [key$, list$.length === 1 ? list$[0] : list$]),
    )
    return `CREATE OR REPLACE FUNCTION a_characteristic_binding(in_kind text, in_type text)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $body$
SELECT ${sqlStringLiteral$(JSON.stringify({object: objects$, definition: compactMap$(definitions$), register: compactMap$(registers$), value_types: valueTypes$}))}::jsonb #> ARRAY[in_kind,in_type];
$body$;
REVOKE ALL ON FUNCTION ${schemaName$}.a_characteristic_binding(text,text) FROM PUBLIC,r1_runtime;`
}

function postgresAccountingBindings$(context$: PostgresPayloadContext$) {
    const coaBindings$: Record<string, Record<string, unknown>> = {}
    const registerBindings$: Record<string, Record<string, unknown>> = {}
    const documentBindings$: Record<string, DocumentRecordBinding$> = {}
    const queryMetaByTypeId$ = new Map<string, AccountingQueryMeta$>()

    for (const [document$, binding$] of postingBindings$([...context$.mainTypeByToken$.keys()])) {
        const type$ = context$.mainTypeByToken$.get(document$)!
        const registers = binding$.registers$.map(register$ => context$.mainTypeByToken$.get(register$)!.id)
        if (binding$.explicit$) type$.posting_registers = [...registers]
        documentBindings$[type$.id] = {...documentRecordModes$(document$), registers, posting: [], undo_posting: []}
    }
    for (const [owner$, table$] of context$.mainTypeByToken$) {
        if (Object.getPrototypeOf(owner$) !== md_chart_of_accounts) continue
        const coa$ = owner$ as typeof md_chart_of_accounts
        const maxExt$ = Number(coa$.max_ext_dimension_count$ ?? 0)
        const plan$ = coa$.ext_dimension_types_plan$
        const planTable$ = plan$ ? context$.mainTypeByToken$.get(plan$) : undefined
        const planRefType$ = plan$ ? context$.typeById$.get(referenceDomainId$(plan$)) : undefined
        const extDimAttr$ = owner$.fields_$?.ext_dimension_types$
        const extDimRow$ = extDimAttr$?.value_type$
        const accountingFlags$ = (coa$.accounting_flags_$?.() ?? []).map(f$ => ({
            name: f$.name$,
            col: f$.name$,
            id: String(postgresFieldId$(owner$, f$)),
        }))
        const extDimFlags$ = (coa$.ext_dimension_accounting_flags_$?.() ?? []).map(f$ => ({
            name: f$.name$,
            col: f$.name$,
            id: extDimRow$ ? String(postgresFieldId$(extDimRow$, f$)) : "",
        }))
        coaBindings$[table$.id] = {
            type_id: table$.id,
            table_name: table$.new_name,
            ref_domain: referenceDomainName$(owner$),
            code_mask: coa$.code_mask$ ?? "",
            auto_order_by_code: Boolean(coa$.auto_order_by_code$),
            order_length: Number(coa$.order_length$ ?? 10),
            max_ext_dimension_count: maxExt$,
            plan_type_id: planTable$?.id ?? null,
            plan_table: planTable$?.new_name ?? null,
            plan_ref_domain: planRefType$?.new_name ?? null,
            ext_dim_field: extDimAttr$?.name$ ?? null,
            ext_dim_kind_field: "ext_dimension_type$",
            ext_dim_to_field: "turnovers_only$",
            accounting_flags: accountingFlags$,
            ext_dimension_accounting_flags: extDimFlags$,
        }
    }

    for (const [owner$, table$] of context$.mainTypeByToken$) {
        if (Object.getPrototypeOf(owner$) !== md_accounting_register) continue
        const reg$ = owner$ as typeof md_accounting_register
        const coa$ = reg$.chart_of_accounts$
        const coaTable$ = context$.mainTypeByToken$.get(coa$)
        const coaRefType$ = context$.typeById$.get(referenceDomainId$(coa$))
        if (!coaTable$ || !coaRefType$) {
            throw new Error(`${metadataTypeName$(owner$)}: chart_of_accounts$ is absent from PostgreSQL payload`)
        }
        const plan$ = coa$.ext_dimension_types_plan$
        const planTable$ = plan$ ? context$.mainTypeByToken$.get(plan$) : undefined
        const planRefType$ = plan$ ? context$.typeById$.get(referenceDomainId$(plan$)) : undefined
        const planUnion$ = plan$?.fields_$?.type$?.value_type$
        const planUnionPhysical$ = planUnion$ ? context$.mainTypeByToken$.get(planUnion$) : undefined
        const planField$ = plan$?.fields_$?.type$
        const extDimBranches$ = planField$ && isCharacteristicTypeField$(planField$) && planUnionPhysical$
            ? Object.fromEntries(characteristicTypeChoices$(planField$).map(member$ => {
                const physical$ = context$.mainTypeByToken$.get(member$)
                if (!physical$) throw new Error(`${table$.new_name} includes an unpublished dimension type`)
                if (physical$.t_typ === "t") return [referenceDomainId$(member$), "r"]
                const branch$ = planUnionPhysical$.attributes.find(a$ => a$.new_type === physical$.id)?.new_name ??
                    (physical$.typ === "md_string" ? "s" : physical$.typ === "md_number" ? "n" : undefined)
                if (!branch$ || !planUnionPhysical$.attributes.some(a$ => a$.new_name === branch$))
                    throw new Error(`${table$.new_name} has no dimension branch for ${physical$.new_name}`)
                return [physical$.id, branch$]
            })) : undefined
        const recorderAttr$ = table$.attributes.find(a$ => a$.new_name === "recorder$")
        const recorderDomain$ = recorderAttr$ ? context$.typeById$.get(recorderAttr$.new_type)?.new_name ?? "uuid" : "uuid"
        const binding$ = accountingRegisterBinding$(owner$)
        const corr$ = Boolean(reg$.correspondence$)
        const padjLen$ = Number(reg$.period_adjustment_length$ ?? 0)
        const maxExt$ = Number(coa$.max_ext_dimension_count$ ?? 0)
        const enableSplit$ = Boolean(reg$.enable_totals_splitting$)

        const fieldTypeMeta$ = (field$: attr_field) => {
            const typeId$ = postgresFieldTypeId$(field$, context$)
            const pt$ = context$.typeById$.get(typeId$)
            return {
                typeId: typeId$,
                typeName: pt$?.new_name ?? "",
                typeSchema: pt$?.typ === "md_shared_scalar" ? "app" : undefined,
                memberTypeIds: pt$?.reference_type_ids?.map(id$ => id$.slice(-4)),
                baseType: pt$?.new_base,
            }
        }

        const dimensions$ = binding$.dimensions$.map(dim$ => {
            const refField$ = dim$.field$ ?? dim$.dr$!
            const meta$ = fieldTypeMeta$(refField$)
            return {
                name: dim$.name$,
                balance: Boolean(dim$.balance$),
                col: !corr$ || dim$.balance$ ? dim$.field$!.name$ : undefined,
                drCol: corr$ && !dim$.balance$ ? dim$.dr$!.name$ : undefined,
                crCol: corr$ && !dim$.balance$ ? dim$.cr$!.name$ : undefined,
                accountingFlag: dim$.accounting_flag$?.name$,
                denyIncompleteValues: dim$.deny_incomplete_values$ ?? false,
                ...meta$,
            }
        })

        const resources$ = binding$.resources$.map(res$ => {
            const refField$ = res$.field$ ?? res$.dr$!
            const meta$ = fieldTypeMeta$(refField$)
            const numType$ = refField$.value_type$ as typeof md_number
            const precision$ = effectiveNumberQualifiers$(numType$).precision$
            return {
                name: res$.name$,
                balance: Boolean(res$.balance$),
                col: !corr$ || res$.balance$ ? res$.field$!.name$ : undefined,
                drCol: corr$ && !res$.balance$ ? res$.dr$!.name$ : undefined,
                crCol: corr$ && !res$.balance$ ? res$.cr$!.name$ : undefined,
                accountingFlag: res$.accounting_flag$?.name$,
                extDimFlag: res$.ext_dimension_accounting_flag$?.name$,
                precision: precision$,
                ...meta$,
            }
        })

        const mapSlots$ = (slots$?: readonly {kind$: attr_field, value$: attr_field}[]) =>
            (slots$ ?? []).map((slot$, idx$) => ({
                slot: idx$ + 1,
                kindCol: slot$.kind$.name$,
                valCol: slot$.value$.name$,
            }))

        const extSlotsDr$ = mapSlots$(corr$ ? binding$.ext_dimensions_dr$ : undefined)
        const extSlotsCr$ = mapSlots$(corr$ ? binding$.ext_dimensions_cr$ : undefined)
        const extSlotsSingle$ = mapSlots$(!corr$ ? binding$.ext_dimensions$ : undefined)

        registerBindings$[table$.id] = {
            type_id: table$.id,
            hex: table$.id.slice(1),
            table_name: table$.new_name,
            coa_type_id: coaTable$.id,
            coa_table: coaTable$.new_name,
            coa_ref_domain: coaRefType$.new_name,
            plan_type_id: planTable$?.id ?? null,
            plan_table: planTable$?.new_name ?? null,
            plan_ref_domain: planRefType$?.new_name ?? null,
            ext_dim_union_type_id: planUnionPhysical$?.id ?? null,
            ext_dim_union_type_name: planUnionPhysical$?.new_name ?? null,
            recorder_domain: recorderDomain$,
            correspondence: corr$,
            period_adjustment_length: padjLen$,
            max_ext_dimension_count: maxExt$,
            enable_totals_splitting: enableSplit$,
            dimensions: dimensions$.map(d$ => ({
                name: d$.name,
                balance: d$.balance,
                col: d$.col ?? d$.name,
                dr_col: d$.drCol ?? null,
                cr_col: d$.crCol ?? null,
                type_id: d$.typeId,
                type_name: d$.typeName,
                accounting_flag: d$.accountingFlag ?? null,
                deny_incomplete_values: d$.denyIncompleteValues,
            })),
            resources: resources$.map(r$ => ({
                name: r$.name,
                balance: r$.balance,
                col: r$.col ?? r$.name,
                dr_col: r$.drCol ?? null,
                cr_col: r$.crCol ?? null,
                type_id: r$.typeId,
                type_name: r$.typeName,
                precision: r$.precision,
                accounting_flag: r$.accountingFlag ?? null,
                ext_dim_flag: r$.extDimFlag ?? null,
            })),
            ext_slots_dr: extSlotsDr$.map(s$ => ({slot: s$.slot, kind_col: s$.kindCol, val_col: s$.valCol})),
            ext_slots_cr: extSlotsCr$.map(s$ => ({slot: s$.slot, kind_col: s$.kindCol, val_col: s$.valCol})),
            ext_slots_single: extSlotsSingle$.map(s$ => ({slot: s$.slot, kind_col: s$.kindCol, val_col: s$.valCol})),
        }

        queryMetaByTypeId$.set(table$.id, {
            coaTypeId: coaTable$.id,
            coaName: coaTable$.new_name,
            coaRefTypeId: coaRefType$.id,
            coaRefTypeName: coaRefType$.new_name,
            planTypeId: planTable$?.id ?? "",
            planName: planTable$?.new_name ?? "",
            planRefTypeId: planRefType$?.id ?? "",
            planRefTypeName: planRefType$?.new_name ?? "",
            extDimUnionTypeId: planUnionPhysical$?.id ?? "",
            extDimUnionTypeName: planUnionPhysical$?.new_name ?? "",
            extDimBranches: extDimBranches$,
            correspondence: corr$,
            periodAdjustmentLength: padjLen$,
            maxExtDimensionCount: maxExt$,
            enableTotalsSplitting: enableSplit$,
            dimensions: dimensions$,
            resources: resources$,
            extSlotsDr: extSlotsDr$,
            extSlotsCr: extSlotsCr$,
            extSlotsSingle: extSlotsSingle$,
        })
    }

    return {
        bindings$: {coa: coaBindings$, register: registerBindings$, document: documentBindings$},
        queryMetaByTypeId$,
    }
}

/** Ordered, static procedure calls. A continuation saves the current subscriber ordinal. */
function postgresViewDispatchSql$(schemaName$: string, triggers$: PostgresTriggerProjection$["beforeView$"]): string {
    const triggerSitePredicateSql$ = (sites$: readonly string[], siteExpression$: string) => sites$.length
        ? `${siteExpression$} = ANY(ARRAY[${sites$.map(site$ => `'${site$}'::a_site_ref`).join(", ")}])`
        : "true";
    const branches$ = triggers$.map((trigger$, index$) => `
    IF view_ctx.subscriber <= ${index$}
       AND (${triggerSitePredicateSql$(trigger$.sites$, "ctx.site")}) THEN
        CALL ${trigger$.procedureName$}(ctx, result, view_ctx);
        IF result.failed OR view_ctx.outcome IN ('clarification','refusal') OR a_hook_pending(ctx) IS NOT NULL THEN RETURN; END IF;
    END IF;
    view_ctx.subscriber := ${index$ + 1};`).join("\n");
    return `CREATE OR REPLACE FUNCTION a_has_view_subscribers(in_site a_site_ref)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $body$
    SELECT ${triggers$.map(trigger$ => `(${triggerSitePredicateSql$(trigger$.sites$, "in_site")})`).join(" OR ") || "false"};
$body$;
CREATE OR REPLACE PROCEDURE a_before_view_dispatch(IN ctx a_ctx, INOUT result a_result, INOUT view_ctx a_before_view_ctx)
LANGUAGE plpgsql AS $body$
BEGIN
    ${branches$ || "NULL;"}
END; $body$;`;
}
