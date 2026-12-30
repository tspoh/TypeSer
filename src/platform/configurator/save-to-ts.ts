import {postingBindings$, type PostingDraft$} from "src/platform/configurator/posting-registers"
import {deletionModes$, writingModes$} from "src/platform/metadata/document-records"
import {cellStyleDeclarations} from "src/platform/styles/cell-style";
import {ui_enum_folders_and_items, sys_attribute_use} from "src/platform/metadata/metadata"
import {choicePolicyToTs$} from "src/platform/configurator/choice-metadata";
import {characteristicTypeChoices$, isCharacteristicTypeField$, isReferenceUnionField$} from "src/platform/metadata/impl-attr";
import {isSharedScalar$, md_scalars, md_scalar_ref_union, sys_info_register_periodicity} from "src/platform/metadata/metadata";
import {STORE_PATH} from "src/platform/core/constants";
import {commandSiteDependencies$, commandGroup$, commandMode$, commandTrigger$, commandTypes$, validateCommand$} from "src/platform/metadata/configuration-commands"
import {accountingSiteLayout$} from "src/platform/metadata/accounting-register"
import {attr_dynamic_view, attr_field, attr_ref, attr_standard, md_accounting_register, md_accumulation_register, md_blob, md_boolean, md_catalog, md_characteristic_type_plan, md_chart_of_accounts, md_exchange_plan, md_command, md_template, md_command_group, md_document_numerator, type Md_command, md_document, md_enum, md_form, md_info_register, md_independent_info_register, md_memory_object, md_metadata, md_number, md_persistent, md_root, type Md_root, md_settings, md_site, md_string, md_style, md_subsystem, md_temporal, md_trigger, md_turnover_register, md_union, standardFieldRequiredByDefault$, sys_trigger_type, value_list_item_any,} from "src/platform/metadata/metadata";
import type {MdTsSourceContext$, MdJsonInstance} from "src/platform/types/types";
import {persistentGuid$, Ref, refTarget$} from "src/platform/runtime/impl-ref";
import {metadataPathParts$} from "src/platform/metadata/metadata-path";
import {createMdTsSourceContext$, metadataClassSourceName$} from "src/platform/configurator/class-source";
import type {sys_ui_form_command} from "src/platform/ui/model/ui-items";
import {autoDynamicViewGuid$, md_dynamic_view} from "src/platform/query/dynamic-view";
import type {Md_object} from "src/platform/metadata/metadata";
import {assertDynamicViewSettings$, projectDynamicViewSettings$} from "src/platform/query/dynamic-view-settings-context";
import type {AccountingDesign$} from "./accounting-design";
import {ExchangeContentDraft$} from "./exchange-content";
import {preserveClassExtensions$, omittedClassReferences$, normalizeManagedImports$, normalizeFormImports$, relativeImportPath$, relocateSourceImports$, projectSiteFormImports$, type SiteFormImportTarget$, projectedSourceReferences$, replaceSourceBlocks$, sourceReferences$, formMetadataSource$, sourceOutsideMdBlocks$, replaceSourceFunction$, dynamicViewFieldsSource$, validateSourceSyntax$} from "src/platform/configurator/source-authoring";
import {validateConfigurationSave$} from "src/platform/configurator/save-validation";
import {compactPredefinedRef$, metadataGuidWithType$, metadataTypeHex$} from "src/platform/core/guid";
import {isRegisterMetadata$, triggerHandlerBindingName$, triggerKind$, triggerKindFromManagedSql$, triggerManagedSql$, triggerRegisterContext$, triggerRlsOperation$, triggerSqlFileName$} from "src/platform/configurator/trigger-source";
import {md_api_service, md_api_operation, md_api_resource} from "src/platform/metadata/api-service";
import {md_report} from "src/platform/query/report-metadata";
import {includesSiteList$, isConfigurationApplicationUser$, mainFormSites$} from "src/platform/configurator/site-policy";

type MetadataSaveRow = {
    readonly md$: Md_root | md_root
    readonly marked_deleted$: boolean
    readonly is_new$: boolean
    readonly changed$?: boolean
    readonly posting_design$?: PostingDraft$
    readonly accounting_design$?: AccountingDesign$
    readonly exchange_content$?: ExchangeContentDraft$
    readonly skd_schema_dirty$?: boolean
    readonly skd_schema_draft$?: unknown
    readonly parentRow?: MetadataSaveRow
    readonly children: Iterable<MetadataSaveRow>
}

export type MetadataSaveRows = Iterable<MetadataSaveRow>
export type FirstStartSource$ = {readonly runId$: string}

type MetadataClassSnapshot = {
    readonly row$: MetadataSaveRow
    readonly class$: Md_root
    readonly owner$?: MetadataClassSnapshot
    readonly folderPath$: string | null
    readonly fields$: readonly MetadataSaveRow[]
    readonly values$: readonly MetadataSaveRow[]
    readonly commands$: readonly MetadataSaveRow[]
}

export type MetadataFieldTypeValidator = (
    row$: MetadataSaveRow,
    owner$: Md_root,
) => string | undefined

type SaveFile = {
    readonly filePath$: string
    readonly newFilePath$?: string
    readonly replacement$: string
    readonly replacement2$?: string
    readonly createContent$?: string
    readonly replacementFallback$?: string
    readonly blockStart$?: string
    readonly blockEnd$?: string
    readonly expectedContent$?: string
    readonly wholeFile$?: boolean
}

export type DynamicViewInitializerSourceUpdate$ = {
    readonly form$: Md_root
    readonly field_name$: string
    readonly next$: md_dynamic_view
}

const sourceName$ = metadataClassSourceName$
const typeAlias$ = (name$: string) => name$.charAt(0).toUpperCase() + name$.slice(1)
const classToken$ = (value$: unknown): value$ is Md_root =>
    typeof value$ === "function" && !!value$.prototype &&
    (value$ === md_root || value$.prototype instanceof md_root)

function triggerOwnerFromValueRow$(valueRow$: MetadataSaveRow, configuration$: Md_root) {
    const groupRow$ = valueRow$.parentRow
    const ownerCandidate$ = groupRow$?.md$ === md_trigger ? groupRow$.parentRow?.md$ : undefined
    return ownerCandidate$ && ownerCandidate$ !== configuration$ && classToken$(ownerCandidate$)
        ? ownerCandidate$
        : undefined
}

function toTsDeep(context$: MdTsSourceContext$, value$: unknown): string {
    if (value$ === null) return "null"
    if (value$ === undefined) return "undefined"
    if (typeof value$ === "string") return JSON.stringify(value$)
    if (typeof value$ === "number" || typeof value$ === "boolean") return String(value$)
    if (typeof value$ === "bigint") return `${value$}n`
    if (typeof value$ === "function") {
        if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(value$.name)) return value$.name
        throw new Error(`TypeScript command action must be a named function`)
    }
    if (value$ instanceof Date) return JSON.stringify(value$.toISOString())

    const serializable$ = value$ as {toJSON?: (mode?: "TS", context$?: MdTsSourceContext$) => unknown}
    if (typeof serializable$.toJSON === "function") {
        const result$ = serializable$.toJSON("TS", context$)
        if (typeof result$ === "string") return result$
        if (result$ !== value$) return toTsDeep(context$, result$)
    }
    if (Array.isArray(value$)) return `[${value$.map(item$ => toTsDeep(context$, item$)).join(", ")}]`
    if (value$ instanceof Set) return `[${[...value$].map(item$ => toTsDeep(context$, item$)).join(", ")}]`
    if (value$ instanceof Map) {
        return `{${[...value$].map(([key$, item$]) =>
            `${JSON.stringify(String(key$))}: ${toTsDeep(context$, item$)}`).join(", ")}}`
    }
    if (typeof value$ === "object") {
        const values$: string[] = []
        for (const [key$, item$] of Object.entries(value$)) {
            if (item$ === undefined) continue
            const sourceKey$ = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key$) ? key$ : JSON.stringify(key$)
            values$.push(`${sourceKey$}: ${toTsDeep(context$, item$)}`)
        }
        return `{${values$.join(", ")}}`
    }
    throw new Error(`Unsupported TypeScript value: ${String(value$)}`)
}

function rowWeight$(row$: MetadataSaveRow): number {
    let result$ = 0
    for (const child$ of row$.children) result$ += 1 + rowWeight$(child$)
    return result$
}

function metadataFolderPath$(row$: MetadataSaveRow): string | null {
    const parts$: string[] = []
    let parent$ = row$.parentRow
    while (parent$) {
        const value$ = parent$.md$
        if (value$ instanceof md_root && !classToken$(value$) &&
            (value$ as any).metadata_$?.description$ === "Folder") {
            parts$.push((value$ as any).name$)
        }
        parent$ = parent$.parentRow
    }
    parts$.reverse()
    return parts$.length ? parts$.join("/") : null
}

function createClassSnapshots$(
    rows$: MetadataSaveRows,
    configuration$: Md_root,
): {
    readonly classes$: readonly MetadataClassSnapshot[]
    readonly classByToken$: ReadonlyMap<Md_root, MetadataClassSnapshot>
} {
    const candidates$ = new Map<Md_root, MetadataSaveRow[]>()
    const predefinedClassRowsByGroup$ = new Map<MetadataSaveRow, MetadataSaveRow[]>()
    const belongsToConfiguration$ = (class$: Md_root) => {
        let parent$ = class$.parent_$
        while (parent$) {
            if (parent$ === configuration$) return true
            parent$ = parent$.parent_$
        }
        return false
    }
    const belongsToSystemFolder$ = (class$: Md_root) =>
        class$.folder_$ === "sys" || class$.folder_$?.startsWith("sys/") === true
    const visitCandidates$ = (sourceRows$: MetadataSaveRows) => {
        for (const row$ of sourceRows$) {
            const value$ = row$.md$
            if (classToken$(value$) && !belongsToSystemFolder$(value$) &&
                (value$ === configuration$ || belongsToConfiguration$(value$) || row$.is_new$)) {
                const rowsForClass$ = candidates$.get(value$) ?? []
                rowsForClass$.push(row$)
                candidates$.set(value$, rowsForClass$)
            }
            if (value$ === md_site || value$ === md_subsystem || value$ === md_command_group || value$ === md_document_numerator || value$ === md_trigger || value$ === md_api_service || value$ === md_api_operation || value$ === md_api_resource) {
                const base$ = value$
                const predefinedClassRows$: MetadataSaveRow[] = []
                for (const class$ of Object.values(configuration$.children)) {
                    if (belongsToSystemFolder$(class$) || class$.parent_$ !== configuration$ ||
                        (base$ === md_trigger ? !(class$.prototype instanceof md_trigger) : Object.getPrototypeOf(class$) !== base$)) continue
                    let valueRows$ = [...row$.children].filter(child$ =>
                        child$.md$ instanceof base$ && child$.md$.metadata_$ === class$)
                    if (base$ === md_trigger || base$ === md_api_service || base$ === md_api_operation || base$ === md_api_resource) {
                        valueRows$ = []
                        const addedValues$ = new Set<md_root>()
                        const collectTriggerValues$ = (sourceRows$: MetadataSaveRows) => {
                            for (const sourceRow$ of sourceRows$) {
                                if (sourceRow$.md$ instanceof base$ &&
                                    sourceRow$.md$.metadata_$ === class$ &&
                                    !addedValues$.has(sourceRow$.md$)) {
                                    addedValues$.add(sourceRow$.md$)
                                    valueRows$.push(sourceRow$)
                                }
                                collectTriggerValues$(sourceRow$.children)
                            }
                        }
                        collectTriggerValues$(rows$)
                    }
                    const classRow$: MetadataSaveRow = {
                        md$: class$,
                        marked_deleted$: row$.marked_deleted$,
                        is_new$: false,
                        parentRow: row$.parentRow,
                        children: valueRows$,
                    }
                    const rowsForClass$ = candidates$.get(class$) ?? []
                    rowsForClass$.push(classRow$)
                    candidates$.set(class$, rowsForClass$)
                    predefinedClassRows$.push(classRow$)
                }
                predefinedClassRowsByGroup$.set(row$, predefinedClassRows$)
            }
            visitCandidates$(row$.children)
        }
    }
    visitCandidates$(rows$)

    const definitionRows$ = new Map<Md_root, MetadataSaveRow>()
    for (const [class$, classRows$] of candidates$) {
        definitionRows$.set(class$, classRows$.reduce((left$, right$) =>
            rowWeight$(right$) > rowWeight$(left$) ? right$ : left$))
    }
    const definitionRowSet$ = new Set(definitionRows$.values())

    const orderedRows$: MetadataSaveRow[] = []
    const visitDefinitions$ = (sourceRows$: MetadataSaveRows) => {
        for (const row$ of sourceRows$) {
            if (definitionRowSet$.has(row$)) orderedRows$.push(row$)
            for (const predefinedClassRow$ of predefinedClassRowsByGroup$.get(row$) ?? []) {
                if (definitionRowSet$.has(predefinedClassRow$)) orderedRows$.push(predefinedClassRow$)
            }
            visitDefinitions$(row$.children)
        }
    }
    visitDefinitions$(rows$)

    const snapshotByRow$ = new Map<MetadataSaveRow, MetadataClassSnapshot>()
    const classByToken$ = new Map<Md_root, MetadataClassSnapshot>()
    for (const row$ of orderedRows$) {
        const class$ = row$.md$ as Md_root
        let ownerRow$ = row$.parentRow
        while (ownerRow$ && !definitionRowSet$.has(ownerRow$)) ownerRow$ = ownerRow$.parentRow
        const candidateOwner$ = ownerRow$ ? snapshotByRow$.get(ownerRow$) : undefined
        const owner$ = candidateOwner$?.class$ === configuration$ ? undefined : candidateOwner$
        const fields$: MetadataSaveRow[] = []
        const values$: MetadataSaveRow[] = []
        const commands$: MetadataSaveRow[] = []
        const collectMembers$ = (sourceRows$: MetadataSaveRows) => {
            for (const memberRow$ of sourceRows$) {
                if (definitionRowSet$.has(memberRow$)) continue
                if (classToken$(memberRow$.md$) && belongsToSystemFolder$(memberRow$.md$)) continue
                if (memberRow$.md$ instanceof attr_field) fields$.push(memberRow$)
                else if (isFormCommand$(memberRow$.md$)) commands$.push(memberRow$)
                else if (memberRow$.md$ instanceof md_root &&
                    memberRow$.md$.metadata_$ === class$ &&
                    !!(memberRow$.md$ as any)[STORE_PATH].predefined_name$) {
                    values$.push(memberRow$)
                }
                collectMembers$(memberRow$.children)
            }
        }
        collectMembers$(row$.children)
        const snapshot$: MetadataClassSnapshot = {
            row$,
            class$,
            owner$,
            folderPath$: class$.prototype instanceof md_command_group ? class$.folder_$ || null : metadataFolderPath$(row$),
            fields$,
            values$,
            commands$,
        }
        snapshotByRow$.set(row$, snapshot$)
        classByToken$.set(class$, snapshot$)
    }
    return {classes$: orderedRows$.map(row$ => snapshotByRow$.get(row$)!), classByToken$}
}

function sourceType$(class$: Md_root) {
    return `typeof ${sourceName$(class$)}`
}

function unionTypeAlias$(role$: string): "RU" | "MU" | "U" | undefined {
    switch (role$) {
        case "attr_ref_union":
        case "attr_ref_union_list":
            return "RU"
        case "attr_memory_union":
        case "attr_memory_union_list":
            return "MU"
        case "attr_scalar_ref_union":
        case "attr_scalar_ref_union_list":
            return "U"
    }
}

function characteristicTypeAtSite$(type$: Md_root, site$?: md_site) {
    return !site$ || type$.code$ < 0 || includesSite$(type$, site$)
}

function fieldContractType$(field$: attr_field) {
    const type$ = field$.value_type$
    return field$.metadata_$.name.endsWith("_list") && type$?.prototype instanceof value_list_item_any
        ? type$.fields_$.value$?.value_type$ ?? type$ : type$
}

function fieldDeclarationType$(field$: attr_field, site$?: md_site): string {
    const role$ = field$.metadata_$.name
    if (field$.metadata_$ === attr_dynamic_view) {
        return `${sourceName$(md_dynamic_view)}<DynamicViewResultRow<ReturnType<typeof ${field$.name$}>>>`
    }
    if (role$ === "attr_event") return "Sys_ui_event<unknown>"
    const valueType$ = fieldContractType$(field$)
    if (!valueType$) return "unknown"
    const valueName$ = sourceName$(valueType$)
    if (isCharacteristicTypeField$(field$) && valueType$.prototype instanceof md_scalar_ref_union) {
        return characteristicTypeChoices$(field$).filter(type$ => characteristicTypeAtSite$(type$, site$))
            .map(type$ => `typeof ${sourceName$(type$)}`).join(" | ") || "never"
    }
    const unionAlias$ = isReferenceUnionField$(field$) ? "RU" : unionTypeAlias$(role$)
    if (role$ === "attr_unknown") return "unknown"
    if (role$ === "attr_data_path") return "string"
    if (role$ === "attr_type") return `typeof ${valueName$}`
    if (role$ === "attr_type_list") return `attr_type_list_wrapper<${sourceType$(valueType$)}>`
    if (
        role$ === "attr_ref" ||
        field$ instanceof attr_standard && (
            valueType$ === md_persistent ||
            valueType$.prototype instanceof md_persistent
        )
    ) return `Ref<${valueName$}>`
    if (unionAlias$ && !role$.endsWith("_list")) return `${unionAlias$}<${sourceType$(valueType$)}>`
    if (role$ === "attr_tree") return `attr_tree_wrapper<${valueName$}>`
    if (role$ === "attr_table" || role$.endsWith("_list")) {
        const item$ = role$.endsWith("_list") ? sourceType$(valueType$) : valueName$
        return `${role$ === "attr_table" ? "attr_table_wrapper" : "attr_list_wrapper"}<${item$}>`
    }
    if (isSharedScalar$(valueType$)) return `ReturnType<typeof ${sourceName$(valueType$)}.adjust_value$>`
    if (valueType$ === md_blob || valueType$.prototype instanceof md_blob) return "BL"
    if (valueType$ === md_boolean || valueType$.prototype instanceof md_boolean) return "boolean"
    if (valueType$ === md_number || valueType$.prototype instanceof md_number) return "number"
    if (valueType$ === md_string || valueType$.prototype instanceof md_string) return "string"
    if (valueType$ === md_temporal || valueType$.prototype instanceof md_temporal) return "Date"
    return valueName$
}

function fieldSpec$(context$: MdTsSourceContext$, owner$: Md_root, field$: attr_field, contractTypes$?: ReadonlySet<Md_root>) {
    const storage$ = (field$ as any)[STORE_PATH] as Record<string, unknown>
    const role$ = field$.metadata_$ as unknown as Md_root
    const valueType$ = fieldContractType$(field$)
    const parts$ = [
        `role: ${sourceName$(role$)}`,
        `type: ${field$.metadata_$ === attr_dynamic_view ? field$.name$ : valueType$ ? sourceName$(valueType$) : "null"}`,
    ]
    for (const [key$, value$] of Object.entries(storage$)) {
        if (key$ === "name$" || key$ === "value_type$" || key$ === "type_resolution_root$" || value$ === undefined) continue
        if (contractTypes$?.has(owner$) && !(key$ in {code$: 1, default_value$: 1})) continue
        if (key$ in {default_value$: 1} && (value$ instanceof Ref || value$ instanceof md_persistent)) {
            const target$ = value$ instanceof Ref ? refTarget$(value$ as Ref<md_persistent>) : value$
            if (contractTypes$?.has(target$.metadata_$)) {
                const ref$ = sourceName$(target$.metadata_$) + ".getRef$(" + JSON.stringify(persistentGuid$(value$)) + ")"
                parts$.push(key$ + ": " + ref$)
                continue
            }
        }
        if (key$ in {use_for$: 1} && value$ === sys_attribute_use.for_item$ ||
            key$ in {choice_folders_and_items$: 1} && value$ === ui_enum_folders_and_items.auto$) continue
        if (key$ in {stored_data$: 1}) {
            if (value$ === false) continue
            if (!(owner$ === md_form || owner$.prototype instanceof md_form)) {
                throw new Error(`stored_data$ is allowed only for forms: ${owner$.name}.${field$.name$}`)
            }
        }
        if (field$ instanceof attr_standard && key$ in {code$: 1}) continue
        if (key$ in {required$: 1} && value$ === (field$ instanceof attr_standard && standardFieldRequiredByDefault$(owner$, field$.name$))) continue
        if (key$ in {info_register_kind$: 1} &&
            !(owner$.prototype instanceof md_independent_info_register ||
                owner$.prototype instanceof md_info_register ||
                owner$.prototype instanceof md_accumulation_register ||
                owner$.prototype instanceof md_turnover_register)) continue
        if (key$ in {main_filter$: 1, deny_incomplete_values$: 1} && value$ == null) continue
        if (key$ in {master$: 1}) {
            if (value$ !== true) continue
            if (!(owner$.prototype instanceof md_independent_info_register)) {
                throw new Error(`master$ is allowed only on md_independent_info_register dimensions: ${owner$.name}.${field$.name$}`)
            }
        }
        if (key$ in {choice_parameters$: 1, choice_parameter_links$: 1}) {
            if (Array.isArray(value$) && value$.length) parts$.push(`${key$}: ${choicePolicyToTs$(value$, key$ in {choice_parameter_links$: 1}, context$)}`)
            continue
        }
        const descriptor$ = field$.metadata_$.fields_$?.[key$ as keyof typeof field$.metadata_$.fields_$]
        const serialized$ = descriptor$?.valueToJSON$(value$, "TS", context$)
        parts$.push(`${key$}: ${serialized$ === undefined ? toTsDeep(context$, value$) : serialized$}`)
    }
    return `{${parts$.join(", ")}}`
}

function styleSheet$(snapshots$: readonly MetadataClassSnapshot[]) {
    return snapshots$.map(item$ => item$.class$).filter((type$): type$ is typeof md_style => type$.prototype instanceof md_style)
        .sort((a$, b$) => a$.name$ < b$.name$ ? -1 : 1)
        .map(type$ => "." + sourceName$(type$) + " { " + cellStyleDeclarations(type$.css_text$) + "; }\n").join("")
}

function staticFieldDescriptors$(class$: Md_root) {
    const result$ = new Map<string, attr_field>()
    const fields$ = (class$ as any).static_fields_$ as Record<string, attr_field> | undefined
    for (const key$ in fields$ ?? {}) result$.set(key$, fields$![key$])
    return result$
}

function staticFieldValues$(context$: MdTsSourceContext$, class$: Md_root, excludedFields$?: ReadonlySet<string>, site$?: md_site) {
    const result$: string[] = []
    const base$ = Object.getPrototypeOf(class$) as Md_root
    const storage$ = (class$ as any)[STORE_PATH] as Record<string, unknown>
    const isForm$ = class$ === md_form || class$.prototype instanceof md_form
    for (const key$ of staticFieldDescriptors$(class$).keys()) {
        if (excludedFields$?.has(key$)) continue
        if (class$.prototype instanceof md_style) {
            if (key$ === "class_name$") { result$.push("class_name$: mdStyles$." + sourceName$(class$)); continue }
            if (key$ === "css_text$") {
                if (!site$) result$.push('css_text$: __IS_DEV__ ? readCellStyle(mdStylesSource$, ' + JSON.stringify(sourceName$(class$))  + ') : ""')
                continue
            }
        }
        if (key$ === "name$" || key$ in {navigation_text$: 1} && !storage$[key$]) continue
        if (!isForm$ && (md_form.isOwnerFormRole_$(key$) || key$ in md_form.default_report_form_roles_$)) continue
        if (isForm$ && key$ in {main_form_sites$: 1} && !(class$ as typeof md_form).main_form_sites$.firstRow) continue
        if (class$.prototype instanceof md_scalar_ref_union && key$ in {characteristic_number_types$: 1} &&
            !(class$ as typeof md_scalar_ref_union).characteristic_number_types$.firstRow) continue
        if (key$ in {schema_name$: 1} && class$.prototype instanceof md_metadata) continue
        let value$ = Object.hasOwn(storage$, key$) ? storage$[key$] : undefined
        if (class$.prototype instanceof md_document) {
            if (key$ in {register_records_deletion$: 1} && value$ === deletionModes$[0]) continue
            if (key$ in {register_records_writing_on_post$: 1} && value$ === writingModes$[0]) continue
        }
        if (class$.prototype instanceof md_independent_info_register) {
            if (key$ in {periodicity$: 1} && value$ === sys_info_register_periodicity.nonperiodic$) continue
            if (key$ in {enable_totals_slice_first$: 1, enable_totals_slice_last$: 1} && !value$) continue
        }
        // Date is the enum's empty value, but omitting mode$ declares Date and time on reload.
        if (class$.prototype instanceof md_temporal && key$ in {mode$: 1}) value$ = (class$ as typeof md_temporal).mode$
        if (value$ === undefined || value$ === null) continue
        if (key$ === "icon$" && Object.is(value$, (base$ as any)?.[key$])) continue
        const field$ = (class$ as any).static_fields_$[key$] as attr_field
        const emitted$ = site$ && key$ in {characteristic_string_types$: 1, characteristic_number_types$: 1} && class$.prototype instanceof md_scalar_ref_union
            ? [...((class$ as typeof md_scalar_ref_union)[key$ as "characteristic_string_types$" | "characteristic_number_types$"])].filter(row$ => characteristicTypeAtSite$(row$.value$, site$))
            : value$
        if (site$ && key$ in {characteristic_number_types$: 1} && Array.isArray(emitted$) && !emitted$.length) continue
        // A new or renamed group has its draft name before the class's static members are reloaded.
        const serialized$ = (key$ in {group$: 1} && value$ instanceof md_command_group || key$ in {codes_periodicity$: 1} && value$ instanceof md_document_numerator) && value$.predefined_name$
            ? `${sourceName$(value$.metadata_$)}.${value$.predefined_name$}`
            : field$.valueToJSON$(emitted$, "TS", context$)
        if (serialized$ !== undefined && serialized$ !== null) {
            result$.push(`${key$}: ${serialized$}`)
        }
    }
    return result$.join(", ")
}

function valuePayload$(context$: MdTsSourceContext$,
    value$: md_root,
    valueRow$?: MetadataSaveRow,
    fieldSources$?: ReadonlyMap<string, string>,
    excludedFields$?: ReadonlySet<string>,
    site$?: md_site,
) {
    const isRef$ = value$ instanceof Ref
    const target$ = isRef$ ? refTarget$(value$ as unknown as Ref<md_persistent>) as md_root : value$
    const storage$ = (target$ as any)[STORE_PATH] as Record<string, unknown>
    const dynamicView$ = target$ instanceof md_dynamic_view
    const parts$: string[] = []
    const emittedFields$ = new Set<string>()
    // Settings have a single physical record with the reserved predefined reference 1.
    if (site$ && target$ instanceof md_settings) return "{ref$: 1}"
    const guid$ = persistentGuid$(value$)
    if (guid$) {
        const compactRef$ = isRef$ ? compactPredefinedRef$(guid$) : null
        const serializedRef$ = compactRef$ ?? metadataGuidWithType$(guid$, target$.metadata_$.code$)
        parts$.push(`ref$: ${typeof serializedRef$ === "number" ? serializedRef$ : JSON.stringify(serializedRef$)}`)
        if (site$ && (target$ instanceof md_catalog || target$ instanceof md_characteristic_type_plan || target$ instanceof md_chart_of_accounts)) return `{${parts$[0]}}`
    } else if (isRef$) {
        throw new Error(`Persistent predefined value has no GUID: ${target$.metadata_$.name}`)
    }
    for (const [key$, value$] of Object.entries(storage$)) {
        if (excludedFields$?.has(key$)) continue
        if (target$ instanceof md_settings && key$ in {description$: 1}) continue
        if (key$ in {ref$: 1, predefined_name$: 1} || dynamicView$ && key$ === "query_text$" || value$ === undefined) continue
        if (!value$ && (key$ in {navigation_text$: 1} || target$ instanceof md_subsystem && key$ in {picture$: 1})) continue
        if (target$ instanceof md_subsystem && key$ in {parent$: 1}) {
            const parent$ = valueRow$?.parentRow?.md$
            if (parent$ instanceof md_subsystem && parent$.metadata_$ === target$.metadata_$) {
                const parentName$ = (parent$ as any)[STORE_PATH].predefined_name$
                if (!parentName$) throw new Error(`Subsystem parent has no predefined name`)
                parts$.push(`parent$: ${sourceName$(parent$.metadata_$ as unknown as Md_root)}.${parentName$}`)
            }
            continue
        }
        const field$ = target$.metadata_$.fields_$?.[key$ as keyof typeof target$.metadata_$.fields_$]
        if (!field$) continue
        const source$ = fieldSources$?.get(key$)
        let serialized$: unknown = source$
        if (target$ instanceof md_api_resource && key$ in {embed_view$: 1} && value$ instanceof Ref) {
            // validateReferences$ admits only live configuration View definitions here.
            serialized$ = `${sourceName$(md_dynamic_view)}.getRef$(${JSON.stringify(persistentGuid$(value$))})`
        }
        if (serialized$ === undefined) {
            serialized$ = field$.valueToJSON$(value$, "TS", context$)
        }
        if (dynamicView$ && key$ === "fields$" && typeof serialized$ === "string") {
            serialized$ = dynamicViewFieldsSource$(serialized$, [...((target$ as md_dynamic_view).fields$?.iterate(true) ?? [])]
                .map(row$ => ({field$: row$.field$?.field$ ?? "", source_field$: row$.field$?.source_field$ || undefined})))
        }
        if (serialized$ !== undefined && serialized$ !== null) parts$.push(`${key$}: ${serialized$}`)
        emittedFields$.add(key$)
    }
    for (const [key$, source$] of fieldSources$ ?? []) {
        if (dynamicView$ && key$ === "query_text$") continue
        if (emittedFields$.has(key$)) continue
        if (!target$.metadata_$.fields_$?.[key$ as keyof typeof target$.metadata_$.fields_$]) {
            throw new Error(`Missing value field ${target$.metadata_$.name}.${key$}`)
        }
        parts$.push(`${key$}: ${source$}`)
    }
    if (dynamicView$) {
        const storedQueryText$ = typeof storage$.query_text$ === "string" ? storage$.query_text$ : ""
        if ((target$ as md_dynamic_view).register_source$) {
            if (storedQueryText$.trim() && storedQueryText$.trim() !== "--no sql") {
                throw new Error(`${target$.metadata_$.name}: register virtual source cannot have query_text$`)
            }
        } else {
            const queryText$ = storedQueryText$.trim() || "--no sql"
            const escapedQueryText$ = queryText$
                .replace(/\\/g, "\\\\")
                .replace(/`/g, "\\`")
                .replace(/\$\{/g, "\\${")
            parts$.push(`...__IS_DEV__?{\n            query_text$: /* language=SQL */\n            \`${escapedQueryText$}\`\n        }:undefined`)
        }
        return `{\n${parts$.map(part$ => `        ${part$},`).join("\n")}\n    }`
    }
    return `{${parts$.join(", ")}}`
}

function isFormCommand$(value$: unknown): value$ is sys_ui_form_command {
    return value$ instanceof md_root && Object.keys({action$: 1, associated_table$: 1, current_row_use$: 1})
        .every(key$ => key$ in value$.metadata_$.fields_$)
}

function commandName$(owner$: Md_root, command$: sys_ui_form_command) {
    for (const [name$, candidate$] of Object.entries(owner$.commands_$ ?? {})) {
        if (Object.hasOwn(owner$.commands_$!, name$) && candidate$ === command$) return name$
    }
    throw new Error(`Missing command name: ${owner$.name}`)
}

function commandPayload$(context$: MdTsSourceContext$, command$: sys_ui_form_command) {
    const storage$ = (command$ as any)[STORE_PATH] as Record<string, unknown>
    const parts$: string[] = []
    for (const [key$, value$] of Object.entries(storage$)) {
        if (value$ === undefined) continue
        const field$ = command$.metadata_$.fields_$?.[key$ as keyof typeof command$.metadata_$.fields_$]
        if (!field$) continue
        const serialized$ = typeof value$ === "function" ? toTsDeep(context$, value$) : field$.valueToJSON$(value$, "TS", context$)
        if (serialized$ !== undefined && serialized$ !== null) parts$.push(`${key$}: ${serialized$}`)
    }
    return `{${parts$.join(", ")}}`
}

function indentBlock$(text$: string, spaces$: number) {
    const indent$ = " ".repeat(spaces$)
    return text$.split("\n").map(line$ => indent$ + line$).join("\n")
}

// Existing form and memory-object files use flat roots. Configuration commands retain their actual owner.
function commandChildren$(snapshots$: readonly MetadataClassSnapshot[], owner$?: MetadataClassSnapshot) {
    return snapshots$.filter(child$ => (child$.class$.prototype instanceof md_command || child$.class$.prototype instanceof md_template) ? child$.owner$ === owner$ : !owner$)
}

function classToTs(context$: MdTsSourceContext$,
    snapshot$: MetadataClassSnapshot,
    fullSourceName$: string,
    aliasOverride$?: string,
    rootChildren$: readonly MetadataClassSnapshot[] = [],
    valueFieldSources$?: ReadonlyMap<md_root, ReadonlyMap<string, string>>,
    excludedStaticFields$?: ReadonlySet<string>,
    excludedValueFields$?: ReadonlySet<string>,
    descriptionOverride$?: string,
    site$?: md_site,
    newTemplateImport$?: string,
    contractTypes$?: ReadonlySet<Md_root>,
    newReportSchemaImport$?: string,
) {
    const class$ = snapshot$.class$
    const alias$ = aliasOverride$ ?? typeAlias$(fullSourceName$)
    const base$ = Object.getPrototypeOf(class$) as Md_root
    const liveFields$ = snapshot$.fields$.filter(row$ => !row$.marked_deleted$)
    const sourceFields$ = class$.prototype instanceof md_persistent
        ? liveFields$.filter(row$ => (row$.md$ as attr_field).name$ !== "ref$")
        : liveFields$
    const liveValues$ = snapshot$.values$.filter(row$ => {
        if (row$.marked_deleted$) return false
        if (!site$ || !(class$.prototype instanceof md_characteristic_type_plan)) return true
        const type$ = (row$.md$ as md_characteristic_type_plan & {type$?: Md_root}).type$
        return !classToken$(type$) || characteristicTypeAtSite$(type$, site$)
    })
    const liveCommands$ = snapshot$.commands$.filter(row$ => !row$.marked_deleted$)
    const isForm$ = class$ === md_form || class$.prototype instanceof md_form
    const declarations$: string[] = []
    if (contractTypes$?.has(class$) && class$.prototype instanceof md_persistent) {
        declarations$.push("static readonly reference_only_$ = true as const")
    }
    const templates$ = rootChildren$.filter(child$ => child$.class$.prototype instanceof md_template)
    if (templates$.length) {
        const members$ = templates$.map(child$ => {
            const name$ = sourceName$(child$.class$)
            const key$ = name$.split("$").filter(Boolean).at(-1)
            return `${key$}$: ${name$}`
        })
        declarations$.push(`static override get templates_$() { return {${members$.join(", ")}} as const }`)
    }
    if (class$.prototype instanceof md_command) {
        const command$ = class$ as Md_command
        const types$ = commandTypes$(command$, snapshot$.owner$?.class$)
        const mode$ = commandMode$(command$, types$)
        const member$ = mode$.id$ === 2 ? "multi_row$" : types$.length ? "single_row$" : "independent$"
        if (types$.length) declarations$.push(`declare static readonly parameter_types$: attr_type_list_wrapper<${types$.map(sourceType$).join(" | ")}>`)
        declarations$.push(`declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.${member$}`)
    }
    for (const fieldRow$ of sourceFields$) {
        const field$ = fieldRow$.md$ as attr_field
        declarations$.push(`declare ${field$.name$}: ${fieldDeclarationType$(field$, site$)}`)
    }
    if (class$ === md_union || class$.prototype instanceof md_union) {
        const members$ = ((class$ as typeof md_union).types_$ ?? []) as readonly Md_root[]
        if (members$.length) {
            declarations$.push(`declare static types$: (${members$.map(member$ =>
                sourceType$(member$)).join(" | ")})`)
        }
    }
    for (const valueRow$ of liveValues$) {
        const value$ = valueRow$.md$ as md_root
        const customTriggerType$ = (value$ instanceof md_api_operation || value$ instanceof md_trigger &&
            value$.trigger_type$ === sys_trigger_type.custom_trigger$) &&
            classToken$(value$.in_type$) && classToken$(value$.out_type$)
            ? `${fullSourceName$} & {readonly in_type$: typeof ${sourceName$(value$.in_type$)}; readonly out_type$: typeof ${sourceName$(value$.out_type$)}}`
            : fullSourceName$
        declarations$.push(`declare static readonly ${(value$ as any)[STORE_PATH].predefined_name$}: ${customTriggerType$}`)
    }
    const formOwner$ = isForm$ ? snapshot$.owner$?.class$ : undefined
    if (formOwner$) declarations$.push(`static readonly owner$: typeof ${sourceName$(formOwner$)}`)
    if (isForm$) declarations$.push("declare static readonly render_form_$: typeof FormJSX")

    if (!site$ && class$.prototype instanceof md_document) {
        const draft$ = snapshot$.row$.posting_design$
        const registers$ = draft$ ? draft$.registers$ : (class$ as typeof md_document).posting_registers_$?.()
        if (registers$) declarations$.push(`static override readonly posting_registers_$ = () => [${registers$.map(sourceName$).join(", ")}] as const`)
    }
    const specParts$: string[] = []
    const accounting$ = !site$ && snapshot$.row$.accounting_design$?.source$()
    if (isForm$) specParts$.push(`static$: () => ({${formOwner$ ? `owner$: ${sourceName$(formOwner$)}, ` : ""}render_form_$: FormJSX} as const satisfies SpecStatic<${alias$}>)`)
    if (site$ && class$.prototype instanceof md_accounting_register) {
        const layout$ = accountingSiteLayout$(class$)
        specParts$.push(`static$: () => ({accounting_layout_$: ${JSON.stringify(layout$)}} as const satisfies SpecStatic<${alias$}>)`)
    }
    const staticValues$ = staticFieldValues$(context$, class$, descriptionOverride$ === undefined
        ? excludedStaticFields$
        : new Set([...(excludedStaticFields$ ?? []), ...Object.keys({description$: 1})]), site$)
    const projectedStaticValues$ = descriptionOverride$ === undefined ? staticValues$
        : [staticValues$, `description$: ${JSON.stringify(descriptionOverride$)}`].filter(Boolean).join(", ")
    specParts$.push(`staticFieldValues$: () => ({${projectedStaticValues$}} as const satisfies SpecStaticValues<${alias$}>)`)
    if (sourceFields$.length) {
        const fields$ = sourceFields$.map(row$ => {
            const field$ = row$.md$ as attr_field
            return `${field$.name$}: ${fieldSpec$(context$, class$, field$, contractTypes$)}`
        }).join(", ")
        specParts$.push(`instanceFields$: () => ({${fields$}} as const satisfies SpecFields<${alias$}>)`)
    }
    if (liveValues$.length) {
        const values$ = liveValues$.map(row$ => {
            const value$ = row$.md$ as md_root
            return `${(value$ as any)[STORE_PATH].predefined_name$}: ${valuePayload$(context$, value$, row$, valueFieldSources$?.get(value$), excludedValueFields$, site$)}`
        }).join(", ")
        specParts$.push(`values$: () => ({${values$}} as const satisfies SpecValues<${alias$}>)`)
    }
    if (isForm$ && liveCommands$.length) {
        const commands$ = liveCommands$.map(row$ => {
            const command$ = row$.md$ as sys_ui_form_command
            return `${commandName$(class$, command$)}: ${commandPayload$(context$, command$)}`
        }).join(", ")
        specParts$.push(`commands$: () => ({${commands$}} as const satisfies SpecCommands)`)
    }
    if (class$ === md_union || class$.prototype instanceof md_union) {
        const members$ = ((class$ as typeof md_union).types_$ ?? []) as readonly Md_root[]
        if (members$.length) {
            specParts$.push(`types$: () => ([${members$.map(sourceName$).join(", ")}] as const satisfies SpecTypes<${alias$}>)`)
        }
    }
    if (rootChildren$.length) {
        specParts$.push(`children$: () => ([\n${rootChildren$.map(child$ => `    ${sourceName$(child$.class$)},`).join("\n")}\n] satisfies SpecChildren<${alias$}>)`)
    }

    // Retained static hooks are appended by preserveClassExtensions$ without a
    // trailing comma. Emit a new accounting hook in exactly the same position.
    const parts$ = specParts$.map(part$ => part$ + ",")
    if (accounting$) parts$.push(`static$: () => ({${accounting$}} as const satisfies SpecStatic<${alias$}>)`)
    const folderPath$ = snapshot$.folderPath$
    const folder$ = folderPath$ && !snapshot$.owner$
        ? `\n    static folder_$ = ${JSON.stringify(folderPath$)}`
        : ""
    const bodyParts$ = [
        declarations$.length ? declarations$.map(line$ => `    ${line$}`).join("\n") : "",
        folder$,
        newTemplateImport$ ? `    static source$(): unknown { return JSON.parse(${newTemplateImport$}) }` : "",
        newReportSchemaImport$ ? `    static override schema_json$(): unknown { return JSON.parse(${newReportSchemaImport$}) }` : "",
        `    static spec_$: any = {\n${parts$.map(part$ => indentBlock$(part$, 8)).join("\n")}\n    } as const satisfies MdModelClassSpec<${alias$}>`,
    ].filter(Boolean)
    const dynamicViewInitializers$ = sourceFields$
        .map(row$ => row$.md$ as attr_field)
        .filter(field$ => field$.metadata_$ === attr_dynamic_view)
        .map(field$ => {
            const value$ = field$.value_type$
            if (!(value$ instanceof md_dynamic_view)) {
                throw new Error(`${fullSourceName$}.${field$.name$} Dynamic View is not materialized`)
            }
            return `function ${field$.name$}() {\n    return ${valuePayload$(context$, value$)} as const\n}`
        })
        .join("\n\n")
    const classSource$ = `export type ${alias$} = typeof ${fullSourceName$}\nexport class ${fullSourceName$} extends ${sourceName$(base$)} {\n${bodyParts$.join("\n")}\n}`
    return dynamicViewInitializers$ ? `${dynamicViewInitializers$}\n\n${classSource$}` : classSource$
}

function visitReferencedValues$(
    value$: unknown,
    visit$: (value$: unknown) => void,
    visited$: WeakSet<object>,
) {
    visit$(value$)
    if (!value$ || typeof value$ !== "object" || visited$.has(value$) || metadataPathParts$(value$)) return
    visited$.add(value$)
    if (value$ instanceof Ref) {
        visitReferencedValues$(refTarget$(value$ as unknown as Ref<md_persistent>), visit$, visited$)
        return
    }
    const storage$ = (value$ as any)[STORE_PATH]
    if (storage$ && typeof storage$ === "object") {
        for (const nested$ of Object.values(storage$)) visitReferencedValues$(nested$, visit$, visited$)
        return
    }
    if (Array.isArray(value$) || value$ instanceof Set) {
        for (const nested$ of value$) visitReferencedValues$(nested$, visit$, visited$)
        return
    }
    if (value$ instanceof Map) {
        for (const nested$ of value$.values()) visitReferencedValues$(nested$, visit$, visited$)
        return
    }
    if (Symbol.iterator in value$) {
        for (const nested$ of value$ as Iterable<unknown>) visitReferencedValues$(nested$, visit$, visited$)
        return
    }
    for (const nested$ of Object.values(value$)) visitReferencedValues$(nested$, visit$, visited$)
}

function validateReferences$(
    classes$: readonly MetadataClassSnapshot[],
    classByToken$: ReadonlyMap<Md_root, MetadataClassSnapshot>,
    configuration$: Md_root,
    validateFieldType$?: MetadataFieldTypeValidator,
) {
    const valueByObject$ = new Map<md_root, MetadataSaveRow>()
    const dynamicViewRefs$ = new Set<string>()
    for (const snapshot$ of classes$) {
        if (!snapshot$.row$.marked_deleted$) {
            if ([md_catalog, md_document, md_enum, md_characteristic_type_plan, md_exchange_plan, md_chart_of_accounts, md_settings,
                md_info_register, md_independent_info_register, md_accumulation_register, md_turnover_register, md_accounting_register]
                .some(base$ => Object.getPrototypeOf(snapshot$.class$) === base$)) {
                dynamicViewRefs$.add(autoDynamicViewGuid$(snapshot$.class$ as Md_object))
            }
            for (const fieldRow$ of snapshot$.fields$) {
                const field$ = fieldRow$.md$
                if (fieldRow$.marked_deleted$ || !(field$ instanceof attr_dynamic_view) || !(field$.value_type$ instanceof md_dynamic_view)) continue
                const guid$ = persistentGuid$(field$.value_type$)
                if (guid$) dynamicViewRefs$.add(guid$)
            }
        }
        for (const valueRow$ of snapshot$.values$) {
            const value$ = valueRow$.md$ as md_root
            valueByObject$.set(value$, valueRow$)
            if (value$ instanceof Ref) valueByObject$.set(refTarget$(value$ as unknown as Ref<md_persistent>) as md_root, valueRow$)
        }
    }
    const errors$: string[] = []
    const reservedClassNames$ = new Set(`
        abort absent absolute abstract access accessor action add admin after aggregate all
        also alter always analyse analyze and any arguments array as asc asensitive
        assert assertion asserts assignment asymmetric async at atomic attach attribute authorization await
        backward before begin between bigint binary bit boolean both breadth break by
        cache call called cascade cascaded case cast catalog catch chain char character
        characteristics check checkpoint class close cluster coalesce collate collation column columns comment
        comments commit committed compression concurrently conditional configuration conflict connection const constraint constraints
        constructor content continue conversion copy cost create cross csv cube current current_catalog
        current_date current_role current_schema current_time current_timestamp current_user cursor cycle data database day deallocate
        debugger dec decimal declare default defaults defer deferrable deferred definer delete delimiter
        delimiters depends depth desc detach dictionary disable discard distinct do document domain
        double drop each else empty enable encoding encrypted end enforced enum error
        escape eval event except exclude excluding exclusive execute exists explain export expression
        extends extension external extract false family fetch filter finalize finally first float
        following for force foreign format forward freeze from full function functions generated
        get global grant granted greatest group grouping groups handler having header hold
        hour identity if ilike immediate immutable implements implicit import in include including
        increment indent index indexes infer inherit inherits initially inline inner inout input
        insensitive insert instanceof instead int integer interface intersect interval into intrinsic invoker
        is isnull isolation join json json_array json_arrayagg json_exists json_object json_objectagg json_query json_scalar
        json_serialize json_table json_value keep key keyof keys label language large last lateral
        leading leakproof least left let level like limit listen load local localtime
        localtimestamp location lock locked logged mapping match matched materialized maxvalue merge merge_action
        meta method minute minvalue mode module month move name names namespace national
        natural nchar nested never new next nfc nfd nfkc nfkd no none
        normalize normalized not nothing notify notnull nowait null nullif nulls number numeric
        object objects of off offset oids old omit on only operator option
        options or order ordinality others out outer over overlaps overlay override overriding
        owned owner package parallel parameter parser partial partition passing password path period
        placing plan plans policy position preceding precision prepare prepared preserve primary prior
        private privileges procedural procedure procedures program protected public publication quote quotes range
        read readonly real reassign recursive ref references referencing refresh reindex relative release
        rename repeatable replace replica require reset restart restrict return returning returns revoke
        right role rollback rollup routine routines row rows rule satisfies savepoint scalar
        schema schemas scroll search second security select sequence sequences serializable server session
        session_user set setof sets share show similar simple skip smallint snapshot some
        source sql stable standalone start statement static statistics stdin stdout storage stored
        strict string strip subscription substring super support switch symbol symmetric sysid system
        system_user table tables tablesample tablespace target temp template temporary text then this
        throw ties time timestamp to trailing transaction transform treat trigger trim true
        truncate trusted try type typeof types uescape unbounded uncommitted unconditional undefined unencrypted
        union unique unknown unlisten unlogged until update user using vacuum valid validate
        validator value values var varchar variadic varying verbose version view views virtual
        void volatile when where while whitespace window with within without work wrapper
        write xml xmlattributes xmlconcat xmlelement xmlexists xmlforest xmlnamespaces xmlparse xmlpi xmlroot xmlserialize
        xmltable year yes yield zone
    `.trim().split(/\s+/))
    const validateValue$ = (owner$: string, value$: unknown) => {
        if (classToken$(value$)) {
            const target$ = classByToken$.get(value$)
            if (target$?.row$.marked_deleted$) errors$.push(`${owner$} references deleted class ${sourceName$(value$)}`)
            else if (value$.parent_$ === configuration$ && !target$) {
                errors$.push(`${owner$} references missing class ${sourceName$(value$)}`)
            }
            return
        }
        if (value$ instanceof md_root) {
            const valueRow$ = valueByObject$.get(value$)
            if (value$ instanceof Ref && !valueRow$ &&
                !(value$ instanceof md_dynamic_view && dynamicViewRefs$.has(value$.ref_guid_$)) &&
                !Object.values(value$.metadata_$.values_$ ?? {}).some(predefined$ => predefined$ === value$)) {
                errors$.push(`${owner$} references a non-predefined value ${(value$ as any).ref_guid_$}`)
                return
            }
            if (valueRow$?.marked_deleted$) {
                errors$.push(`${owner$} references deleted value ${sourceName$(value$.metadata_$ as unknown as Md_root)}.${(value$ as any)[STORE_PATH].predefined_name$}`)
            }
            const targetClass$ = classByToken$.get(value$.metadata_$ as unknown as Md_root)
            if ((value$ as any)[STORE_PATH].predefined_name$ &&
                (value$.metadata_$ as unknown as Md_root).parent_$ === configuration$ &&
                !valueRow$) {
                errors$.push(`${owner$} references missing value ${sourceName$(value$.metadata_$ as unknown as Md_root)}.${(value$ as any)[STORE_PATH].predefined_name$}`)
            }
            if (targetClass$?.row$.marked_deleted$) {
                errors$.push(`${owner$} references value of deleted class ${sourceName$(targetClass$.class$)}`)
            }
        }
    }
    const triggerContainers$ = classes$.filter(snapshot$ =>
        !snapshot$.row$.marked_deleted$ && snapshot$.class$.prototype instanceof md_trigger)
    if (triggerContainers$.length > 1) errors$.push(`Configuration has more than one trigger class`)
    for (const snapshot$ of classes$) {
        if (snapshot$.row$.marked_deleted$) continue
        const ownerName$ = sourceName$(snapshot$.class$)
        if (ownerName$.startsWith("a_")) errors$.push(`Class ${ownerName$} uses the reserved runtime prefix a_`)
        const isMainClass$ = !snapshot$.owner$ && snapshot$.class$ !== configuration$
        if (isMainClass$ && ownerName$.length > 58) {
            errors$.push(`Main class name ${JSON.stringify(ownerName$)} exceeds 58 characters`)
        } else if (!isMainClass$ && ownerName$.length > 63) {
            errors$.push(`Generated class name ${JSON.stringify(ownerName$)} exceeds 63 characters`)
        }
        const isTriggerContainer$ = snapshot$.class$.prototype instanceof md_trigger && ownerName$ === "trigger"
        if (snapshot$.class$.prototype instanceof md_trigger && !isTriggerContainer$) {
            errors$.push(`Trigger class must be named "trigger"`)
        }
        if (snapshot$.class$ !== configuration$ && !isTriggerContainer$ && reservedClassNames$.has(ownerName$.toLowerCase())) {
            errors$.push(`Class name ${JSON.stringify(ownerName$)} is reserved`)
        }
        const base$ = Object.getPrototypeOf(snapshot$.class$) as Md_root
        if (classByToken$.get(base$)?.row$.marked_deleted$) {
            errors$.push(`${ownerName$} extends deleted class ${sourceName$(base$)}`)
        } else if (base$.parent_$ === configuration$ && !classByToken$.has(base$)) {
            errors$.push(`${ownerName$} extends missing class ${sourceName$(base$)}`)
        }
        for (const fieldRow$ of snapshot$.fields$) {
            if (fieldRow$.marked_deleted$) continue
            const field$ = fieldRow$.md$ as attr_field
            const storedType$ = field$.value_type$
            const type$ = field$.metadata_$.name.endsWith("_list") &&
                storedType$?.prototype instanceof value_list_item_any
                ? storedType$.fields_$.value$?.value_type$ ?? storedType$
                : storedType$
            const fieldTypeError$ = validateFieldType$?.(fieldRow$, snapshot$.class$)
            if (fieldTypeError$) errors$.push(`${ownerName$}.${field$.name$}: ${fieldTypeError$}`)
            if (type$ && classByToken$.get(type$)?.row$.marked_deleted$) {
                errors$.push(`${ownerName$}.${field$.name$} references deleted class ${sourceName$(type$)}`)
            } else if (type$?.parent_$ === configuration$ && !classByToken$.has(type$)) {
                errors$.push(`${ownerName$}.${field$.name$} references missing class ${sourceName$(type$)}`)
            }
        }
        for (const member$ of (snapshot$.class$ as typeof md_union).types_$ ?? []) {
            if (classByToken$.get(member$)?.row$.marked_deleted$) {
                errors$.push(`${ownerName$}.types$ references deleted class ${sourceName$(member$)}`)
            } else if (member$.parent_$ === configuration$ && !classByToken$.has(member$)) {
                errors$.push(`${ownerName$}.types$ references missing class ${sourceName$(member$)}`)
            }
        }
        const visited$ = new WeakSet<object>()
        const staticStorage$ = (snapshot$.class$ as any)[STORE_PATH] as Record<string, unknown>
        for (const key$ of staticFieldDescriptors$(snapshot$.class$).keys()) {
            if (!Object.hasOwn(staticStorage$, key$)) continue
            visitReferencedValues$(
                staticStorage$[key$],
                value$ => validateValue$(`${ownerName$}.${key$}`, value$),
                visited$,
            )
        }
        for (const commandRow$ of snapshot$.commands$) {
            if (commandRow$.marked_deleted$) continue
            visitReferencedValues$(
                (commandRow$.md$ as any)[STORE_PATH],
                value$ => validateValue$(`${ownerName$}.${commandName$(snapshot$.class$, commandRow$.md$ as sys_ui_form_command)}`, value$),
                visited$,
            )
        }
        for (const valueRow$ of snapshot$.values$) {
            if (valueRow$.marked_deleted$) continue
            visitReferencedValues$(
                (valueRow$.md$ as any)[STORE_PATH],
                value$ => validateValue$(`${ownerName$}.${(valueRow$.md$ as any)[STORE_PATH].predefined_name$}`, value$),
                visited$,
            )
        }
    }
    if (errors$.length) throw new Error(errors$.join("\n"))
}

function formFileName$(name$: string) {
    if (!name$ || !/^[a-z][a-z0-9_$]*$/.test(name$)) throw new Error(`Invalid form source name: ${name$}`)
    return `${name$}.tsx`
}

function configurationFilePath$(configuration$: Md_root) {
    const sourcePath$ = configuration$.src_path_$
    if (!sourcePath$) throw new Error("Configuration source path is unavailable")
    const match$ = /(?:^|&)path=([^&]+):\d+$/.exec(sourcePath$)
    if (!match$) throw new Error(`Invalid configuration source path: ${sourcePath$}`)
    return decodeURIComponent(match$[1])
}

function formAutoImportModulePath$(targetFilePath$: string) {
    return targetFilePath$.replace(/\\/g, "/").replace(/\.[^.\/]+$/, "")
}

function generatedImports$(
    code$: string,
    ownClasses$: readonly MetadataClassSnapshot[],
    mainClasses$: readonly MetadataClassSnapshot[],
    mainModulePath$: string,
    formFile$: boolean,
    outputPath$: string,
    options$: {
        allowedExternalModule$?: (module$: string, type$: Md_root) => boolean,
        extraRoots$?: readonly Md_root[],
        typeOnlyExcluded$?: ReadonlySet<string>,
        targetModules$?: ReadonlyMap<Md_root, string>,
        originalClasses$?: readonly MetadataClassSnapshot[],
    } = {},
) {
    const {allowedExternalModule$, extraRoots$ = [], typeOnlyExcluded$, targetModules$, originalClasses$} = options$
    const references$ = sourceReferences$(code$)
    const retired$ = new Set(originalClasses$?.filter(snapshot$ => !snapshot$.row$.is_new$ &&
        (snapshot$.row$.marked_deleted$ || snapshot$.class$.name !== sourceName$(snapshot$.class$))).map(snapshot$ => snapshot$.class$))
    const ownTokens$ = new Set(ownClasses$.map(snapshot$ => snapshot$.class$))
    const mainTokens$ = new Set(mainClasses$.map(snapshot$ => snapshot$.class$))
    const importsByModule$ = new Map<string, Set<string>>()
    const visited$ = new Set<Md_root>()
    const collect$ = (classes$: readonly Md_root[]) => {
        for (const class$ of classes$) {
            if (visited$.has(class$)) continue
            visited$.add(class$)
            collect$(Object.values(class$.children ?? {}))
            if (ownTokens$.has(class$)) continue
            const name$ = originalClasses$ ? class$.name : sourceName$(class$)
            if ((!references$.has(name$) && !retired$.has(class$)) || typeOnlyExcluded$?.has(name$)) continue
            let module$: string
            if (mainTokens$.has(class$)) {
                module$ = mainModulePath$
            } else if (targetModules$?.has(class$)) {
                module$ = targetModules$.get(class$)!
            } else {
                const match$ = /(?:^|&)path=([^&]+):\d+$/.exec(class$.src_path_$ ?? "")
                if (!match$) throw new Error(`Source module path is unavailable for ${name$}`)
                module$ = decodeURIComponent(match$[1]).replace(/\\/g, "/").replace(/\.[^.\/]+$/, "")
            }
            if (allowedExternalModule$ && !allowedExternalModule$(module$, class$)) {
                throw new Error(`${name$} - missing`)
            }
            if (!module$.startsWith("src/platform/") && !module$.startsWith(".")) {
                module$ = relativeImportPath$(outputPath$, module$)
            }
            const names$ = importsByModule$.get(module$) ?? new Set<string>()
            names$.add(name$)
            importsByModule$.set(module$, names$)
        }
    }
    collect$(Object.values(md_root.children))
    for (const root$ of extraRoots$) collect$(Object.values(root$.children ?? {}))
    for (const snapshot$ of mainClasses$) collect$(Object.values(snapshot$.class$.children ?? {}))
    if (targetModules$) collect$([...targetModules$.keys()])
    if (originalClasses$) collect$(originalClasses$.map(snapshot$ => snapshot$.class$))
    const materializedImports$ = [...importsByModule$]
        .sort(([left$], [right$]) => left$.localeCompare(right$))
        .map(([module$, names$]) =>
            `import {${[...names$].sort().join(", ")}} from ${JSON.stringify(module$)};`)
    const imports$ = [
        `import type {BL, MdModelClassSpec, MU, RU, SpecChildren, ${formFile$ ? "SpecCommands, " : ""}SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";`,
        formFile$ ? `import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";` :
            `import type {Sys_ui_event} from "src/platform/ui/contracts/types-ui";`,
        `import type {Ref} from "src/platform/runtime/impl-ref";`,
        ...(references$.has("attr_type_list_wrapper") ? [`import type {attr_type_list_wrapper} from "src/platform/metadata/tree-wrappers";`] : []),
        ...(references$.has("DynamicViewResultRow")
            ? [`import type {DynamicViewResultRow} from "src/platform/query/dynamic-view";`]
            : []),
        ...(references$.has("path") ? [`import {path} from "src/platform/metadata/metadata-path";`] : []),
        ...(references$.has("keyNames$") ? [`import {keyNames$} from "src/platform/core/key-names";`] : []),
        ...(references$.has("ExchangePlanBinding$") ? ['import type {ExchangePlanBinding$} from "src/platform/metadata/metadata";'] : []),
        ...materializedImports$,
    ]
    return imports$.join("\n")
}

function newFormFile$(imports$: string, code$: string, formName$: string, file$: string) {
    const source$ = `import {console_log} from "src/platform/auth/pre-helpers";

// auto code here:
/*<<MD*/
${code$}
/*MD>>*/

// custom code here:
function FormJSX(form: FForm<Form>) {
    console_log(${JSON.stringify(`todo: ${formName$}`)})
    const {Form$} = form
    return <Form$>todo ${formName$}</Form$>
}
`
    return normalizeFormImports$(source$, imports$, file$)
}

async function devPost$<Result$ extends object = Record<string, unknown>>(endpoint$: string, body$: unknown) {
    const response$ = await fetch(`/api/dev/${endpoint$}`, {
        method: "POST",
        headers: {"Content-Type": "application/json", "X-Deploy-Token": __DEV_TOKEN__},
        body: JSON.stringify(body$),
    })
    if (!response$.ok) {
        try { void response$.body?.cancel()?.catch?.(() => {}) } catch {}
        throw new Error(`${endpoint$}: ${response$.status} ${response$.statusText}`)
    }
    const result$ = await response$.json()
    if (result$?.ok !== 1) throw new Error(`${endpoint$}: ${JSON.stringify(result$?.msg ?? result$)}`)
    return result$ as Result$ & {ok: 1}
}

export async function readExchangeSource$(configuration$: Md_root) {
    return (await readAuthoringSource$(configurationFilePath$(configuration$))).content
}

async function readAuthoringSource$(filePath$: string) {
    const result$ = await devPost$<{content: string, source_protocol?: number}>("get-md", {filePath: filePath$})
    if (result$.source_protocol !== 2) throw new Error("Source authoring protocol 2 requires restarting the development Java host before Save to TS / Save Sites")
    if (typeof result$.content !== "string") throw new Error("Source content is unavailable: " + filePath$)
    return result$
}

type SourceFileRequest$ = {filePath: string, newFilePath?: string, replacement: string, replacement2?: string, replacementFallback?: string, blockStart?: string, blockEnd?: string, createIfAbsent: boolean, expectedContent?: string, wholeFile?: boolean}
type SiteFileRequest$ = {sourceFilePath: string, targetFilePath: string, replacements: string[], expectedContent?: string, replacementContent?: string}
type FirstSourceBody$ = {runId: string, files: readonly SourceFileRequest$[]} | {runId: string, sourceFilePath: string, sites: readonly {siteId: number, name: string}[], files: readonly SiteFileRequest$[]}
async function firstSourcePost$<Result$ extends object>(step$: "ts" | "sites", body$: FirstSourceBody$): Promise<Result$> {
    const response$ = await fetch(`/api/dba/first-start/${step$}`, {method: "POST", credentials: "same-origin",
        headers: {"Content-Type": "application/json", "X-Deploy-Token": __DEV_TOKEN__}, body: JSON.stringify(body$)})
    if (!response$.ok) {
        try { void response$.body?.cancel()?.catch?.(() => {}) } catch {}
        throw new Error(`First ${step$} response is unconfirmed`)
    }
    const result$ = await response$.json()
    if (result$?.ok !== 1) throw new Error(`First ${step$} was refused: ${JSON.stringify(result$.msg ?? result$.code)}`)
    return result$ as Result$
}
async function writeFiles$(files$: readonly SaveFile[], firstStart$?: FirstStartSource$) {
    for (const file$ of files$) {
        if (!/\.tsx?$/.test(file$.newFilePath$ ?? file$.filePath$)) continue
        if (!file$.wholeFile$ && file$.createContent$ === undefined) throw new Error(`TypeScript save requires a complete AST-prepared source: ${file$.filePath$}`)
        validateSourceSyntax$(file$.createContent$ ?? file$.replacement$)
    }
    const requests$ = files$.map(file$ => ({
            filePath: file$.filePath$,
            newFilePath: file$.newFilePath$,
            replacement: file$.createContent$ ?? file$.replacement$,
            replacement2: file$.replacement2$,
            replacementFallback: file$.replacementFallback$,
            blockStart: file$.blockStart$,
            blockEnd: file$.blockEnd$,
            createIfAbsent: file$.createContent$ !== undefined,
            expectedContent: file$.expectedContent$,
            wholeFile: file$.wholeFile$,
        }))
    type Saved$ = {save_id: string, written: number, created: number, renamed: number}
    const result$ = firstStart$ ? await firstSourcePost$<Saved$>("ts", {runId: firstStart$.runId$, files: requests$}) : await devPost$<Saved$>("save-files", requests$)
    return {
        ...result$,
        complete$: () => {
            if (firstStart$) throw new Error("Automatic source completion belongs to the Java owner")
            return devPost$("complete-save-files", {saveId: result$.save_id})
        },
    }
}

function classSourceFilePath$(class$: Md_root) {
    const sourcePath$ = class$.src_path_$
    if (!sourcePath$) throw new Error(`Source path is unavailable for ${sourceName$(class$)}`)
    const match$ = /(?:^|&)path=([^&]+):\d+$/.exec(sourcePath$)
    if (!match$) throw new Error(`Invalid source path for ${sourceName$(class$)}: ${sourcePath$}`)
    return decodeURIComponent(match$[1]).replace(/\\/g, "/")
}

function relativeModulePath$(fromFilePath$: string, targetFilePath$: string) {
    return relativeImportPath$(fromFilePath$, formAutoImportModulePath$(targetFilePath$))
}

function includesSite$(value$: Md_root | md_root, site$: object) {
    const sites$ = (value$ as md_root & {readonly sites$?: Iterable<{readonly value$: md_site}>}).sites$
    return includesSiteList$(sites$, site$)
}

function projectSiteSubsystems$(
    subsystemSnapshots$: readonly MetadataClassSnapshot[],
    consumers$: readonly MetadataClassSnapshot[],
) {
    const usedSubsystems$ = new Set<md_subsystem>()
    for (const consumer$ of consumers$) {
        let subsystem$ = (consumer$.class$ as Md_root & {readonly sub_system$?: md_subsystem}).sub_system$
        const hierarchy$ = new Set<md_subsystem>()
        while (subsystem$ instanceof md_subsystem && subsystem$ !== subsystem$.metadata_$.empty_value_$) {
            if (hierarchy$.has(subsystem$)) {
                throw new Error(`Subsystem hierarchy cycle at ${String(subsystem$)}`)
            }
            hierarchy$.add(subsystem$)
            usedSubsystems$.add(subsystem$)
            subsystem$ = subsystem$.parent$
        }
    }
    return subsystemSnapshots$.map(snapshot$ => ({
        ...snapshot$,
        values$: snapshot$.values$.filter(row$ => usedSubsystems$.has(row$.md$ as md_subsystem)),
    }))
}

function materializeDynamicViewFields$(
    snapshots$: readonly MetadataClassSnapshot[],
    configuration$: Md_root,
) {
    for (const snapshot$ of snapshots$) {
        if (snapshot$.row$.marked_deleted$) continue
        for (const fieldRow$ of snapshot$.fields$) {
            if (fieldRow$.marked_deleted$) continue
            const field$ = fieldRow$.md$ as attr_field
            if (field$.metadata_$ !== attr_dynamic_view) continue
            if (snapshot$.class$ !== md_form && !(snapshot$.class$.prototype instanceof md_form)) {
                throw new Error(`${sourceName$(snapshot$.class$)}.${field$.name$} Dynamic View must belong to a form`)
            }
            const fieldCode$ = Number(field$.code$)
            if (!Number.isInteger(fieldCode$) || fieldCode$ <= 0 || fieldCode$ > 0xFFFF) {
                throw new Error(`${sourceName$(snapshot$.class$)}.${field$.name$} has invalid Dynamic View field code$ ${field$.code$}`)
            }
            const ref$ = `00000000-0000-0000-0000-${metadataTypeHex$(fieldCode$)}` +
                `${metadataTypeHex$(Number(snapshot$.class$.code$))}${metadataTypeHex$(Number(md_dynamic_view.code$))}`
            const source$ = field$.value_type$
            const json$ = source$ instanceof md_dynamic_view
                ? source$.toJSON()
                : typeof source$ === "function"
                    ? (source$ as unknown as () => MdJsonInstance<md_dynamic_view>)()
                    : undefined
            if (!json$ || typeof json$ !== "object" || Array.isArray(json$)) {
                throw new Error(`${sourceName$(snapshot$.class$)}.${field$.name$} has no Dynamic View initializer or instance`)
            }
            const dynamicView$ = md_dynamic_view.adjust_value$({...json$, ref$}, configuration$)
            assertDynamicViewSettings$(dynamicView$, `${sourceName$(snapshot$.class$)}.${field$.name$}`)
            ;(field$ as any)[STORE_PATH].value_type$ = dynamicView$
        }
    }
}

export type SaveSitesToTsResult$ = {
    readonly saved_sites: number
    readonly files: readonly string[]
    readonly removed_files: number
}

function validateSiteDynamicViewFields$(
    siteName$: string,
    formSnapshots$: readonly MetadataClassSnapshot[],
    availableTypes$: ReadonlySet<Md_root>,
    isConfigurationOwned$: (type$: Md_root) => boolean,
    errors$: string[],
    seenErrors$: Set<string>,
) {
    const requireType$ = (ownerName$: string, fieldName$: string, type$: Md_root | null | undefined) => {
        if (!type$ || !classToken$(type$)) return
        const valueType$ = type$.prototype instanceof value_list_item_any
            ? type$.fields_$.value$?.value_type$ ?? type$
            : type$
        if (!classToken$(valueType$) || !isConfigurationOwned$(valueType$) || availableTypes$.has(valueType$)) return
        const message$ = `Site ${siteName$}: ${ownerName$}.${fieldName$} references ${sourceName$(valueType$)} - missing`
        if (!seenErrors$.has(message$)) {
            seenErrors$.add(message$)
            errors$.push(message$)
        }
    }
    for (const snapshot$ of formSnapshots$) {
        const ownerName$ = sourceName$(snapshot$.class$)
        for (const fieldRow$ of snapshot$.fields$) {
            if (fieldRow$.marked_deleted$) continue
            const field$ = fieldRow$.md$ as attr_field
            if (field$.metadata_$ !== attr_dynamic_view) continue
            const view$ = field$.value_type$
            if (!(view$ instanceof md_dynamic_view)) {
                throw new Error(`${ownerName$}.${field$.name$} Dynamic View is not materialized`)
            }
            requireType$(ownerName$, field$.name$, view$.main_table$)
            for (const row$ of view$.fields$?.iterate(true) ?? []) {
                requireType$(ownerName$, field$.name$, row$.field$?.source_type$)
                requireType$(ownerName$, field$.name$, row$.field$?.value_type$)
            }
            const projection$ = projectDynamicViewSettings$(view$)
            for (const projectedField$ of projection$.projected_field_by_path$.values()) {
                requireType$(ownerName$, field$.name$, projectedField$.value_type$)
            }
        }
    }
}

function validateSiteDependencies$(
    siteName$: string,
    site$: md_site,
    configuration$: Md_root,
    isConfigurationOwned$: (type$: Md_root) => boolean,
    siteSnapshots$: readonly MetadataClassSnapshot[],
    selectedForms$: readonly MetadataClassSnapshot[],
    liveClasses$: readonly MetadataClassSnapshot[],
    nearestForm$: (snapshot$: MetadataClassSnapshot) => MetadataClassSnapshot | undefined,
    referenceOnlyTargets$: ReadonlySet<Md_root>,
    excludedStaticFields$: ReadonlySet<string>,
    excludedDefaultRoles$: ReadonlySet<string>,
    contractStaticFields$: Readonly<Record<string, number>>,
    errors$: string[],
    seenErrors$: Set<string>,
) {
    const selectedAvailable$ = new Set<Md_root>([
        configuration$,
        ...siteSnapshots$
            .filter(snapshot$ => !referenceOnlyTargets$.has(snapshot$.class$))
            .map(snapshot$ => snapshot$.class$),
    ])
    const siteAvailable$ = new Set<Md_root>([
        configuration$,
        ...siteSnapshots$.map(snapshot$ => snapshot$.class$),
    ])
    const requireType$ = (
        ownerName$: string,
        location$: string,
        type$: Md_root | null | undefined,
        available$: ReadonlySet<Md_root>,
    ) => {
        if (!type$ || !classToken$(type$)) return
        const resolved$ = type$.prototype instanceof value_list_item_any
            ? type$.fields_$.value$?.value_type$ ?? type$
            : type$
        if (!classToken$(resolved$) || !isConfigurationOwned$(resolved$) || available$.has(resolved$)) return
        const message$ = `Site ${siteName$}: ${ownerName$}.${location$} references ${sourceName$(resolved$)} - missing`
        if (!seenErrors$.has(message$)) {
            seenErrors$.add(message$)
            errors$.push(message$)
        }
    }
    const visitSiteValue$ = (
        ownerName$: string,
        location$: string,
        value$: unknown,
        available$: ReadonlySet<Md_root>,
        visited$ = new WeakSet<object>(),
    ) => {
        if (value$ === null || value$ === undefined) return
        if (classToken$(value$)) {
            requireType$(ownerName$, location$, value$, available$)
            return
        }
        if (typeof value$ !== "object" || visited$.has(value$) || metadataPathParts$(value$)) return
        visited$.add(value$)
        if (value$ instanceof Ref || value$ instanceof md_persistent) {
            const targetType$ = (value$ instanceof Ref
                ? refTarget$(value$ as unknown as Ref<md_persistent>).metadata_$
                : value$.metadata_$) as unknown as Md_root
            if (classToken$(targetType$)) requireType$(ownerName$, location$, targetType$, available$)
            return
        }
        if (value$ instanceof md_root) {
            const targetType$ = value$.metadata_$ as unknown as Md_root
            if (classToken$(targetType$)) requireType$(ownerName$, location$, targetType$, available$)
            if (value$ instanceof md_dynamic_view) return
            const storage$ = (value$ as any)[STORE_PATH]
            if (storage$ && typeof storage$ === "object") {
                for (const nested$ of Object.values(storage$)) {
                    visitSiteValue$(ownerName$, location$, nested$, available$, visited$)
                }
            }
            return
        }
        if (Array.isArray(value$) || value$ instanceof Set) {
            for (const nested$ of value$) visitSiteValue$(ownerName$, location$, nested$, available$, visited$)
            return
        }
        if (value$ instanceof Map) {
            for (const nested$ of value$.values()) visitSiteValue$(ownerName$, location$, nested$, available$, visited$)
            return
        }
        if (Symbol.iterator in value$) {
            for (const nested$ of value$ as Iterable<unknown>) {
                visitSiteValue$(ownerName$, location$, nested$, available$, visited$)
            }
            return
        }
        for (const nested$ of Object.values(value$)) visitSiteValue$(ownerName$, location$, nested$, available$, visited$)
    }
    const checkSnapshot$ = (
        snapshot$: MetadataClassSnapshot,
        available$: ReadonlySet<Md_root>,
        isFormRoot$: boolean,
        excludedStatic$: ReadonlySet<string>,
    ) => {
        const class$ = snapshot$.class$
        const ownerName$ = sourceName$(class$)
        const isRefOnly$ = referenceOnlyTargets$.has(class$)
        const isForm$ = class$ === md_form || class$.prototype instanceof md_form
        requireType$(ownerName$, "extends", Object.getPrototypeOf(class$) as Md_root, available$)
        if (isFormRoot$) {
            const formOwner$ = snapshot$.owner$?.class$ ?? (class$ as typeof md_form).owner$
            if (formOwner$) requireType$(ownerName$, "owner$", formOwner$, selectedAvailable$)
        }
        if (class$.prototype instanceof md_template && snapshot$.owner$) {
            requireType$(ownerName$, "owner$", snapshot$.owner$.class$, selectedAvailable$)
        }
        if (class$ === md_union || class$.prototype instanceof md_union) {
            for (const member$ of ((class$ as typeof md_union).types_$ ?? []) as readonly Md_root[]) {
                requireType$(ownerName$, "types$", member$, available$)
            }
        }
        const staticStorage$ = (class$ as any)[STORE_PATH] as Record<string, unknown>
        for (const key$ of staticFieldDescriptors$(class$).keys()) {
            if (isRefOnly$ && !(key$ in contractStaticFields$)) continue
            if (!isRefOnly$ && excludedStatic$.has(key$)) continue
            if (key$ === "name$" || key$ === "icon$") continue
            if (class$.prototype instanceof md_style && (key$ === "class_name$" || key$ === "css_text$")) continue
            if (!isForm$ && (md_form.isOwnerFormRole_$(key$) || key$ in md_form.default_report_form_roles_$)) continue
            if (key$ in {schema_name$: 1} && class$.prototype instanceof md_metadata) continue
            if (key$ in {characteristic_string_types$: 1, characteristic_number_types$: 1} && class$.prototype instanceof md_scalar_ref_union) continue
            if (!Object.hasOwn(staticStorage$, key$)) continue
            const value$ = staticStorage$[key$]
            if (value$ === undefined || value$ === null) continue
            visitSiteValue$(ownerName$, key$, value$, available$)
        }
        for (const fieldRow$ of snapshot$.fields$) {
            if (fieldRow$.marked_deleted$) continue
            const field$ = fieldRow$.md$ as attr_field
            if (class$.prototype instanceof md_persistent && field$.name$ === "ref$") continue
            if (field$.metadata_$ === attr_dynamic_view) continue
            requireType$(ownerName$, field$.name$, fieldContractType$(field$), available$)
            const fieldStorage$ = (field$ as any)[STORE_PATH] as Record<string, unknown>
            for (const [key$, value$] of Object.entries(fieldStorage$)) {
                if (key$ === "name$" || key$ === "value_type$" || key$ === "type_resolution_root$" || value$ === undefined || value$ === null) continue
                if (isRefOnly$ && !(key$ in {code$: 1, default_value$: 1})) continue
                if (field$ instanceof attr_standard && key$ in {code$: 1}) continue
                visitSiteValue$(ownerName$, `${field$.name$}.${key$}`, value$, available$)
            }
        }
        if (!(class$.prototype instanceof md_settings || class$.prototype instanceof md_catalog ||
            class$.prototype instanceof md_characteristic_type_plan || class$.prototype instanceof md_chart_of_accounts)) {
            for (const valueRow$ of snapshot$.values$) {
                if (valueRow$.marked_deleted$) continue
                const rawValue$ = valueRow$.md$ as md_root
                const target$ = rawValue$ instanceof Ref
                    ? refTarget$(rawValue$ as unknown as Ref<md_persistent>) as md_root
                    : rawValue$
                const valueName$ = (target$ as any)[STORE_PATH]?.predefined_name$ ?? "<value>"
                const valueStorage$ = (target$ as any)[STORE_PATH] as Record<string, unknown>
                for (const [key$, value$] of Object.entries(valueStorage$)) {
                    if (excludedStaticFields$.has(key$)) continue
                    if (key$ in {ref$: 1, predefined_name$: 1} || value$ === undefined || value$ === null) continue
                    if ((target$ instanceof md_trigger || target$ instanceof md_api_operation) && key$ in {handler$: 1}) continue
                    if (!target$.metadata_$.fields_$?.[key$ as keyof typeof target$.metadata_$.fields_$]) continue
                    visitSiteValue$(ownerName$, `${valueName$}.${key$}`, value$, available$)
                }
            }
        }
        if (isForm$) {
            for (const commandRow$ of snapshot$.commands$) {
                if (commandRow$.marked_deleted$) continue
                const command$ = commandRow$.md$ as sys_ui_form_command
                visitSiteValue$(ownerName$, commandName$(class$, command$), (command$ as any)[STORE_PATH], available$)
            }
        }
    }
    for (const snapshot$ of siteSnapshots$) {
        checkSnapshot$(snapshot$, siteAvailable$, false, excludedStaticFields$)
    }
    for (const formRoot$ of selectedForms$) {
        const formFields$ = includesSiteList$(mainFormSites$(formRoot$.class$ as typeof md_form), site$)
            ? excludedStaticFields$ : excludedDefaultRoles$
        const group$ = liveClasses$.filter(snapshot$ => nearestForm$(snapshot$) === formRoot$)
        const formAvailable$ = new Set<Md_root>([
            ...siteAvailable$,
            ...group$.map(snapshot$ => snapshot$.class$),
        ])
        for (const snapshot$ of group$) {
            checkSnapshot$(snapshot$, formAvailable$, snapshot$ === formRoot$,
                snapshot$ === formRoot$ ? formFields$ : excludedStaticFields$)
        }
    }
}

export async function saveSitesToTs(
    configuration$: Md_root,
    tree$: MetadataSaveRows,
    firstStart$?: FirstStartSource$,
): Promise<SaveSitesToTsResult$> {
    if (!__DEV_TOKEN__) throw new Error("Save Sites requires a local development token")
    const context$ = createMdTsSourceContext$()
    const rootRow$ = [...tree$][0]
    if (!rootRow$) throw new Error("Metadata tree root is missing")
    if (rootRow$.changed$) throw new Error("Save to TS and reload the clean configuration before Save Sites")

    const {classes$, classByToken$} = createClassSnapshots$(tree$, configuration$)
    const liveClasses$ = classes$.filter(snapshot$ => !snapshot$.row$.marked_deleted$)
    validateConfigurationSave$(liveClasses$.map(snapshot$ => ({
        class$: snapshot$.class$,
        owner$: snapshot$.owner$?.class$,
        fields$: snapshot$.fields$
            .filter(row$ => !row$.marked_deleted$)
            .map(row$ => row$.md$ as attr_field),
        values$: snapshot$.values$
            .filter(row$ => !row$.marked_deleted$)
            .map(row$ => row$.md$ as md_root),
    })))
    const nearestForm$ = (snapshot$: MetadataClassSnapshot) => {
        let cursor$: MetadataClassSnapshot | undefined = snapshot$
        while (cursor$) {
            if (cursor$.class$ === md_form || cursor$.class$.prototype instanceof md_form) return cursor$
            cursor$ = cursor$.owner$
        }
    }
    const mainClasses$ = liveClasses$.filter(snapshot$ =>
        snapshot$.class$ !== configuration$ && !nearestForm$(snapshot$))
    const mainEmissionOrder$ = [...mainClasses$].sort((left$, right$) => {
        if (left$.owner$ === right$) return -1
        if (right$.owner$ === left$) return 1
        return liveClasses$.indexOf(left$) - liveClasses$.indexOf(right$)
    })
    const configurationSnapshot$ = classByToken$.get(configuration$)
    if (!configurationSnapshot$) throw new Error("Configuration row is unavailable")
    const siteContainerSnapshots$ = mainEmissionOrder$.filter(snapshot$ =>
        Object.getPrototypeOf(snapshot$.class$) === md_site)
    if (!siteContainerSnapshots$.length) return {saved_sites: 0, files: [], removed_files: 0}

    const mdPath$ = configurationFilePath$(configuration$)
    const sourcePrefix$ = mdPath$.slice(0, mdPath$.lastIndexOf("/") + 1)
    const sourceResult$ = await readAuthoringSource$(mdPath$)
    if (typeof sourceResult$.content !== "string") throw new Error("Configuration source content is unavailable")
    const excludedStaticFields$ = new Set(["sites$", "main_form_sites$"])
    const excludedDefaultRoles$ = new Set([...excludedStaticFields$, ...Object.keys(md_form.main_form_roles_$)])
    const subsystemSnapshots$ = mainEmissionOrder$.filter(snapshot$ =>
        Object.getPrototypeOf(snapshot$.class$) === md_subsystem)
    const triggerSnapshots$ = mainEmissionOrder$.filter(snapshot$ =>
        snapshot$.class$.prototype instanceof md_trigger || snapshot$.class$.prototype instanceof md_api_operation)
    const formRoots$ = liveClasses$.filter(snapshot$ =>
        snapshot$.class$ === md_form || snapshot$.class$.prototype instanceof md_form)
    const mdFormsPath$ = `${sourcePrefix$}md-forms.tsx`
    const generatedFiles$: string[] = []
    const pendingFiles$: {sourceFilePath: string, targetFilePath: string, replacements: string[], expectedContent?: string, replacementContent?: string}[] = []
    const siteNames$: string[] = []
    const firstSites$: {siteId: number, name: string}[] = []
    const siteDependencyErrors$: string[] = []
    const seenSiteDependencyErrors$ = new Set<string>()
    const isConfigurationOwned$ = (type$: Md_root) => {
        if (isSharedScalar$(type$)) return false
        if (classByToken$.has(type$)) return true
        let parent$ = type$.parent_$
        while (parent$) {
            if (parent$ === configuration$) return true
            parent$ = parent$.parent_$
        }
        return false
    }
    let savedSites$ = 0

    for (const siteContainer$ of siteContainerSnapshots$) {
        for (const siteRow$ of siteContainer$.values$) {
            if (siteRow$.marked_deleted$) continue
            const site$ = siteRow$.md$ as md_site
            const siteGuid$ = persistentGuid$(site$)
            if (!siteGuid$) throw new Error(`Site value in ${sourceName$(siteContainer$.class$)} has no persistent identity`)
            const siteCode$ = compactPredefinedRef$(siteGuid$)
            if (!siteCode$ || siteCode$ > 7) throw new Error(`Site ${siteGuid$} must use a compact predefined reference in 1..7`)
            if (siteCode$ === 1) continue
            const siteTarget$ = site$ instanceof Ref
                ? refTarget$(site$ as unknown as Ref<md_persistent>) as md_site
                : site$
            const siteName$ = (siteTarget$ as any)[STORE_PATH].predefined_name$ as string | undefined
            if (!siteName$ || !/^[a-z][a-z0-9_]*\$$/.test(siteName$)) {
                throw new Error(`Invalid site source name: ${siteName$ ?? "<empty>"}`)
            }
            if (siteName$ in {open_ai$: 1}) continue
            siteNames$.push(siteName$)
            firstSites$.push({siteId: siteCode$, name: siteName$})

            const projectedTriggerSnapshots$ = triggerSnapshots$.map(snapshot$ => ({
                ...snapshot$,
                values$: snapshot$.values$.filter(row$ => {
                    const trigger$ = row$.md$
                    if (!(trigger$ instanceof md_trigger || trigger$ instanceof md_api_operation) ||
                        triggerKind$(trigger$) !== sys_trigger_type.custom_trigger$) return false
                    const inputType$ = trigger$.in_type$
                    const outputType$ = trigger$.out_type$
                    const triggerSites$ = [...(trigger$ instanceof md_api_operation ? trigger$.service$.sites$ : trigger$.sites$)]
                    return (triggerSites$.length === 0 || includesSite$(trigger$, site$)) &&
                        classToken$(inputType$) && classToken$(outputType$) &&
                        includesSite$(inputType$, site$) && includesSite$(outputType$, site$)
                }),
            })).filter(snapshot$ => snapshot$.values$.length > 0)
            const siteTriggers$ = new Set(projectedTriggerSnapshots$.flatMap(snapshot$ => snapshot$.values$.map(row$ => row$.md$)))
            const siteMembers$ = new Set(mainEmissionOrder$.filter(snapshot$ =>
                isConfigurationApplicationUser$(snapshot$.class$, configuration$) || includesSite$(snapshot$.class$, site$)
            ).map(snapshot$ => snapshot$.class$))
            const availableType$ = (type$: Md_root) => type$.code$ < 0 || siteMembers$.has(type$)
            const selectedSnapshots$ = mainEmissionOrder$.filter(snapshot$ => {
                const type$ = snapshot$.class$
                if (!siteMembers$.has(type$) || subsystemSnapshots$.includes(snapshot$) || triggerSnapshots$.includes(snapshot$) ||
                    siteContainerSnapshots$.includes(snapshot$) || type$.prototype instanceof md_command_group || type$.prototype instanceof md_document_numerator ||
                    type$.prototype instanceof md_api_service || type$.prototype instanceof md_api_resource) return false
                if (!(type$.prototype instanceof md_command)) return true
                const command$ = type$ as Md_command, owner$ = snapshot$.owner$?.class$
                if (!commandSiteDependencies$(command$, owner$, availableType$, trigger$ => siteTriggers$.has(trigger$))) return false
                validateCommand$(command$, owner$)
                return true
            })
            const usedGroups$ = new Set(selectedSnapshots$.filter(snapshot$ => snapshot$.class$.prototype instanceof md_command)
                .map(snapshot$ => commandGroup$(snapshot$.class$ as Md_command)))
            const projectedGroups$ = mainEmissionOrder$.filter(snapshot$ => snapshot$.class$.prototype instanceof md_command_group)
                .map(snapshot$ => ({...snapshot$, values$: snapshot$.values$.filter(row$ => usedGroups$.has(row$.md$ as md_command_group))}))
                .filter(snapshot$ => snapshot$.values$.length)
            const usedNumerators$ = new Set(selectedSnapshots$.filter(snapshot$ => snapshot$.class$.prototype instanceof md_document)
                .map(snapshot$ => (snapshot$.class$ as typeof md_document).codes_periodicity$))
            const projectedNumerators$ = mainEmissionOrder$.filter(snapshot$ => snapshot$.class$.prototype instanceof md_document_numerator)
                .map(snapshot$ => ({...snapshot$, values$: snapshot$.values$.filter(row$ => usedNumerators$.has(row$.md$ as md_document_numerator))}))
                .filter(snapshot$ => snapshot$.values$.length)
            const selectedForms$ = formRoots$.filter(snapshot$ =>
                includesSite$(snapshot$.class$, site$))
            const selectedFormSnapshots$ = liveClasses$.filter(snapshot$ => {
                const formRoot$ = nearestForm$(snapshot$)
                return !!formRoot$ && selectedForms$.includes(formRoot$)
            })
            materializeDynamicViewFields$(selectedFormSnapshots$, configuration$)
            const siteErrorStart$ = siteDependencyErrors$.length
            validateSiteDynamicViewFields$(siteName$, selectedFormSnapshots$, new Set([
                configuration$,
                ...selectedSnapshots$.map(snapshot$ => snapshot$.class$),
                ...selectedFormSnapshots$.map(snapshot$ => snapshot$.class$),
            ]), isConfigurationOwned$, siteDependencyErrors$, seenSiteDependencyErrors$)
            const projectedSubsystemSnapshots$ = projectSiteSubsystems$(
                subsystemSnapshots$,
                [...selectedSnapshots$, ...selectedForms$],
            )
            const referenceOnlyTargets$ = new Set<Md_root>()
            // A site always has its application user. Its references and public command
            // results may point to types for which this site needs only a typed identity.
            const referenceSources$ = new Set(selectedSnapshots$.filter(snapshot$ =>
                isConfigurationApplicationUser$(snapshot$.class$, configuration$)))
            for (const triggerSnapshot$ of projectedTriggerSnapshots$) {
                for (const triggerRow$ of triggerSnapshot$.values$) {
                    const outputType$ = (triggerRow$.md$ as md_trigger).out_type$
                    const outputSnapshot$ = typeof outputType$ === "function" ? classByToken$.get(outputType$) : undefined
                    if (!outputSnapshot$) throw new Error("Public CustomTrigger output type is unavailable")
                    referenceSources$.add(outputSnapshot$)
                }
            }
            const visitedContracts$ = new Set<Md_root>()
            const collectContract$ = (target$: Md_root, source$: string) => {
                if (target$.code$ < 0 || visitedContracts$.has(target$)) return
                visitedContracts$.add(target$)
                const snapshot$ = classByToken$.get(target$)
                if (!snapshot$ || snapshot$.row$.marked_deleted$ || target$.parent_$ !== configuration$ ||
                    !(target$.prototype instanceof md_persistent || target$.prototype instanceof md_union ||
                      target$.prototype instanceof md_scalars || target$.prototype instanceof md_memory_object)) {
                    if (!availableType$(target$)) throw new Error(source$ + " has unavailable contract type " + sourceName$(target$))
                    return
                }
                if (!availableType$(target$)) referenceOnlyTargets$.add(target$)
                const base$ = Object.getPrototypeOf(target$) as Md_root
                if (classByToken$.has(base$)) collectContract$(base$, source$)
                if (target$.prototype instanceof md_union) {
                    for (const member$ of (target$ as typeof md_union).types_$) collectContract$(member$, source$)
                }
                if (target$.prototype instanceof md_memory_object) referenceSources$.add(snapshot$)
            }
            for (const source$ of referenceSources$) {
                for (const row$ of source$.fields$) {
                    if (row$.marked_deleted$) continue
                    const field$ = row$.md$ as attr_field
                    const type$ = fieldContractType$(field$)
                    const path$ = sourceName$(source$.class$) + "." + field$.name$
                    if (classToken$(type$)) collectContract$(type$, path$)
                    const default$ = field$.default_value$
                    if ((default$ instanceof Ref || default$ instanceof md_persistent) && classToken$(default$.metadata_$)) {
                        collectContract$(default$.metadata_$, path$)
                    }
                }
            }
            const siteDataSnapshots$ = mainEmissionOrder$.flatMap(snapshot$ =>
                selectedSnapshots$.includes(snapshot$) ? [snapshot$] : !referenceOnlyTargets$.has(snapshot$.class$) ? [] :
                [{...snapshot$, fields$: snapshot$.class$.prototype instanceof md_memory_object ? snapshot$.fields$ : [],
                    values$: [], commands$: [], folderPath$: null}])
            const contractStaticFields$ = {code$: 1, length$: 1, fixed_char$: 1, digit_count$: 1, precision$: 1, mode$: 1,
                min_value$: 1, max_value$: 1, max_length$: 1, multi_line$: 1}
            const siteValueFieldSources$ = new Map<md_root, ReadonlyMap<string, string>>()
            for (const snapshot$ of projectedTriggerSnapshots$) {
                for (const row$ of snapshot$.values$) {
                    siteValueFieldSources$.set(row$.md$ as md_root, new Map([["handler$", JSON.stringify("")]]))
                }
            }
            const siteSnapshots$ = [
                ...projectedSubsystemSnapshots$,
                ...projectedGroups$, ...projectedNumerators$,
                ...siteDataSnapshots$,
                ...projectedTriggerSnapshots$,
            ]
            validateSiteDependencies$(
                siteName$,
                site$,
                configuration$,
                isConfigurationOwned$,
                siteSnapshots$,
                selectedForms$,
                liveClasses$,
                nearestForm$,
                referenceOnlyTargets$,
                excludedStaticFields$,
                excludedDefaultRoles$,
                contractStaticFields$,
                siteDependencyErrors$,
                seenSiteDependencyErrors$,
            )
            if (siteDependencyErrors$.length > siteErrorStart$) continue
            const siteOwnClasses$ = [configurationSnapshot$, ...siteSnapshots$]
            const siteBody$ = preserveClassExtensions$(sourceResult$.content, [
                classToTs(context$,
                    configurationSnapshot$,
                    sourceName$(configuration$),
                    "Configuration",
                    commandChildren$(siteSnapshots$),
                    undefined,
                    excludedStaticFields$,
                    undefined,
                    `${configuration$.description$ || sourceName$(configuration$)} — ${siteTarget$.description$ || siteName$}`,
                    site$,
                ),
                ...siteSnapshots$.map(snapshot$ =>
                    classToTs(context$,
                        snapshot$,
                        sourceName$(snapshot$.class$),
                        undefined,
                        commandChildren$(siteSnapshots$, snapshot$),
                        siteValueFieldSources$,
                        referenceOnlyTargets$.has(snapshot$.class$)
                            ? new Set([...staticFieldDescriptors$(snapshot$.class$).keys()]
                                .filter(key$ => !(key$ in contractStaticFields$)))
                            : excludedStaticFields$,
                        excludedStaticFields$,
                        undefined,
                        site$, undefined, referenceOnlyTargets$,
                    )),
            ].join("\n\n"), undefined, new Set(["posting_registers_$", "characteristics_binding_$", "accounting_flags_$", "ext_dimension_accounting_flags_$", "accounting_binding_$", "exchange_plan_binding_$", "schema_json$"]), new Set([...referenceOnlyTargets$].map(sourceName$)))
            const sitePath$ = `${sourcePrefix$}sites/${siteName$}/md.tsx`
            const siteOwnTokens$ = new Set(siteOwnClasses$.map(snapshot$ => snapshot$.class$))
            const siteSource$ = relocateSourceImports$(sourceResult$.content, mdPath$, sitePath$)
            const projectedRefs$ = projectedSourceReferences$(siteSource$, siteBody$)
            const canonicalModule$ = relativeModulePath$(sitePath$, mdPath$)
            const typeImports$ = new Set<string>()
            const typeOnlyExcluded$ = new Set<string>()
            const mergedTypeAliases$: string[] = []
            for (const snapshot$ of [configurationSnapshot$, ...mainEmissionOrder$]) {
                if (siteOwnTokens$.has(snapshot$.class$) || isSharedScalar$(snapshot$.class$)) continue
                const className$ = sourceName$(snapshot$.class$)
                const aliasName$ = typeAlias$(className$)
                if (projectedRefs$.values$.has(className$)) {
                    const message$ = `Site ${siteName$}: preserved source references ${className$} - missing`
                    if (!seenSiteDependencyErrors$.has(message$)) {
                        seenSiteDependencyErrors$.add(message$)
                        siteDependencyErrors$.push(message$)
                    }
                    continue
                }
                for (const name$ of [className$, aliasName$]) {
                    if (!projectedRefs$.types$.has(name$)) continue
                    typeOnlyExcluded$.add(name$)
                    const valueKind$ = projectedRefs$.topLevelValues$.get(name$)
                    if (valueKind$) {
                        mergedTypeAliases$.push(`${valueKind$ === "local" ? "" : "export "}type ${name$} = import(${JSON.stringify(canonicalModule$)}).${name$};`)
                    } else {
                        typeImports$.add(name$)
                    }
                }
            }
            if (siteDependencyErrors$.length > siteErrorStart$) continue
            const platformImports$ = generatedImports$(
                siteBody$,
                siteOwnClasses$,
                [],
                "",
                false,
                sitePath$,
                {
                    allowedExternalModule$: (module$, type$) => module$.startsWith("src/platform/") ||
                        isSharedScalar$(type$) && module$.startsWith(sourcePrefix$),
                    extraRoots$: [configuration$], typeOnlyExcluded$,
                },
            )
            const sourceTypeImport$ = typeImports$.size
                ? `import type {${[...typeImports$].sort().join(", ")}} from ${JSON.stringify(canonicalModule$)};`
                : ""
            const siteStyleSheet$ = styleSheet$(selectedSnapshots$)
            if (siteStyleSheet$) {
                const cssPath$ = sourcePrefix$ + "md-styles.module.css"
                const css$ = await readAuthoringSource$(cssPath$)
                const target$ = sourcePrefix$ + "sites/" + siteName$ + "/md-styles.module.css"
                pendingFiles$.push({sourceFilePath: cssPath$, targetFilePath: target$, replacements: [], expectedContent: css$.content, replacementContent: siteStyleSheet$})
                generatedFiles$.push(target$)
            }
            const siteManagedBody$ = mergedTypeAliases$.length
                ? [...mergedTypeAliases$.sort(), "", siteBody$].join("\n")
                : siteBody$
            const replacement$ = [platformImports$, sourceTypeImport$, siteStyleSheet$ ? 'import mdStyles$ from "./md-styles.module.css";' : "", "", siteManagedBody$]
                .filter((part$, index$) => part$ || index$ === 2)
                .join("\n")
            const omittedClasses$ = new Set(mainEmissionOrder$.filter(snapshot$ =>
                !selectedSnapshots$.includes(snapshot$))
                .map(snapshot$ => sourceName$(snapshot$.class$)))
            pendingFiles$.push({
                sourceFilePath: mdPath$,
                targetFilePath: sitePath$,
                replacements: [replacement$],
                expectedContent: sourceResult$.content,
                replacementContent: normalizeManagedImports$(replaceSourceBlocks$(siteSource$, [replacement$]), replacement$, sitePath$, 0, siteSource$, false,
                    omittedClassReferences$(sourceResult$.content, omittedClasses$)),
            })
            generatedFiles$.push(sitePath$)

            const selectedFormTargetByClass$ = new Map<Md_root, string>()
            for (const candidateForm$ of selectedForms$) {
                selectedFormTargetByClass$.set(
                    candidateForm$.class$,
                    `${sourcePrefix$}sites/${siteName$}/forms/${formFileName$(sourceName$(candidateForm$.class$))}`,
                )
            }
            const siteFormExports$: {readonly name$: string, readonly path$: string}[] = []
            for (const formRoot$ of selectedForms$) {
                const formFields$ = includesSiteList$(mainFormSites$(formRoot$.class$ as typeof md_form), site$)
                    ? excludedStaticFields$ : excludedDefaultRoles$
                const group$ = liveClasses$.filter(snapshot$ => nearestForm$(snapshot$) === formRoot$)
                const directChildren$ = group$.filter(snapshot$ => snapshot$.owner$ === formRoot$)
                const emissionOrder$ = [
                    ...group$.filter(snapshot$ => snapshot$ !== formRoot$),
                    formRoot$,
                ]
                let formCode$ = emissionOrder$.map(snapshot$ =>
                    classToTs(context$,
                        snapshot$,
                        sourceName$(snapshot$.class$),
                        snapshot$ === formRoot$ ? "Form" : undefined,
                        snapshot$ === formRoot$ ? directChildren$ : [],
                        undefined,
                        snapshot$ === formRoot$ ? formFields$ : excludedStaticFields$,
                    )).join("\n\n")
                const sourceFormPath$ = classSourceFilePath$(formRoot$.class$)
                const targetFormPath$ = selectedFormTargetByClass$.get(formRoot$.class$)!
                const siteMainModule$ = relativeModulePath$(targetFormPath$, sitePath$)
                const sourceForm$ = await readAuthoringSource$(sourceFormPath$)
                if (typeof sourceForm$.content !== "string") {
                    throw new Error(`get-md returned no source content for ${sourceFormPath$}`)
                }
                formCode$ = preserveClassExtensions$(sourceForm$.content, formCode$)
                const projectedFormModules$ = new Map<Md_root, string>()
                const projectedFormModuleSet$ = new Set<string>()
                const siteFormTargets$: SiteFormImportTarget$[] = []
                for (const candidateForm$ of formRoots$) {
                    const candidateTargetPath$ = selectedFormTargetByClass$.get(candidateForm$.class$)
                    const siteFormModule$ = candidateTargetPath$ ? relativeModulePath$(targetFormPath$, candidateTargetPath$) : undefined
                    if (siteFormModule$) projectedFormModuleSet$.add(siteFormModule$)
                    siteFormTargets$.push({
                        name$: sourceName$(candidateForm$.class$),
                        canonicalPath$: classSourceFilePath$(candidateForm$.class$),
                        siteModule$: siteFormModule$,
                    })
                }
                for (const member$ of selectedFormSnapshots$) {
                    const ownerForm$ = nearestForm$(member$)
                    const candidateTargetPath$ = ownerForm$ ? selectedFormTargetByClass$.get(ownerForm$.class$) : undefined
                    if (candidateTargetPath$) {
                        projectedFormModules$.set(member$.class$, relativeModulePath$(targetFormPath$, candidateTargetPath$))
                    }
                }
                const relocatedFormSource$ = relocateSourceImports$(sourceForm$.content, sourceFormPath$, targetFormPath$)
                const projectedImports$ = projectSiteFormImports$(
                    relocatedFormSource$, targetFormPath$, mdPath$, siteMainModule$,
                    siteOwnClasses$.map(snapshot$ => sourceName$(snapshot$.class$)), siteFormTargets$, omittedClasses$)
                if (projectedImports$.missingForms$.length) {
                    const formName$ = sourceName$(formRoot$.class$)
                    for (const targetName$ of projectedImports$.missingForms$) {
                        const message$ = `Site ${siteName$}: ${formName$} imports form ${targetName$} - missing`
                        if (!seenSiteDependencyErrors$.has(message$)) {
                            seenSiteDependencyErrors$.add(message$)
                            siteDependencyErrors$.push(message$)
                        }
                    }
                    continue
                }
                const metadataImports$ = generatedImports$(
                    formCode$,
                    group$,
                    siteOwnClasses$,
                    siteMainModule$,
                    true,
                    targetFormPath$,
                    {
                        allowedExternalModule$: (module$, type$) => module$.startsWith("src/platform/") || module$ === siteMainModule$ ||
                            projectedFormModuleSet$.has(module$) || isSharedScalar$(type$) && module$.startsWith(sourcePrefix$),
                        typeOnlyExcluded$: projectedImports$.typeOnlyFormBindings$, targetModules$: projectedFormModules$,
                    },
                )
                const formImports$ = [metadataImports$, projectedImports$.imports$].filter(Boolean).join("\n")
                pendingFiles$.push({
                    sourceFilePath: sourceFormPath$,
                    targetFilePath: targetFormPath$,
                    replacements: [formCode$],
                    expectedContent: sourceForm$.content,
                    replacementContent: normalizeFormImports$(replaceSourceBlocks$(projectedImports$.source$, [formCode$]), formImports$, targetFormPath$, projectedImports$.obsoleteImports$),
                })
                generatedFiles$.push(targetFormPath$)
                siteFormExports$.push({name$: sourceName$(formRoot$.class$), path$: targetFormPath$})
            }

            const siteMdFormsPath$ = `${sourcePrefix$}sites/${siteName$}/md-forms.tsx`
            const siteFormsImports$ = siteFormExports$.map(form$ => {
                const fileName$ = form$.path$.slice(form$.path$.lastIndexOf("/") + 1).replace(/\.tsx$/, "")
                return `import {${form$.name$}} from "./forms/${fileName$}";`
            })
            const siteMdForms$ = [
                ...siteFormsImports$,
                "",
                "export const forms = [",
                ...siteFormExports$.map(form$ => `    ${form$.name$},`),
                "] as const",
            ].join("\n")
            pendingFiles$.push({
                sourceFilePath: mdFormsPath$,
                targetFilePath: siteMdFormsPath$,
                replacements: [siteMdForms$],
            })
            generatedFiles$.push(siteMdFormsPath$)
            savedSites$++
        }
    }
    // Complete metadata/import preflight for every site before clearing or replacing any file.
    if (siteDependencyErrors$.length) throw new Error(siteDependencyErrors$.join("\n"))
    if (firstStart$) return firstSourcePost$<SaveSitesToTsResult$>("sites", {runId: firstStart$.runId$, sourceFilePath: mdPath$, sites: firstSites$, files: pendingFiles$})
    const cleared$ = siteNames$.length
        ? await devPost$("clear-site-forms", {sourceFilePath: mdPath$, siteNames: siteNames$}) as {removed_files: number}
        : {removed_files: 0}
    for (const pendingFile$ of pendingFiles$) await devPost$("recreate-from-md", pendingFile$)
    return {saved_sites: savedSites$, files: generatedFiles$, removed_files: cleared$.removed_files}
}

function dynamicViewTypeImports$(formFilePath$: string, view$: md_dynamic_view) {
    const requiredByModule$ = new Map<string, Set<string>>()
    if ([...(view$.fields$?.iterate(true) ?? [])].some(row$ => !!row$.field$?.field$)) {
        requiredByModule$.set("src/platform/core/key-names", new Set(["keyNames$"]))
    }
    for (const row$ of view$.fields$?.iterate(true) ?? []) {
        for (const type$ of [row$.field$?.source_type$, row$.field$?.value_role$, row$.field$?.value_type$]) {
            if (!type$ || !classToken$(type$)) continue
            const typeFilePath$ = classSourceFilePath$(type$)
            if (typeFilePath$ === formFilePath$) continue
            const module$ = typeFilePath$.startsWith("src/platform/") ? formAutoImportModulePath$(typeFilePath$) : relativeModulePath$(formFilePath$, typeFilePath$)
            const names$ = requiredByModule$.get(module$) ?? new Set<string>()
            names$.add(sourceName$(type$))
            requiredByModule$.set(module$, names$)
        }
    }
    return [...requiredByModule$].map(([module$, names$]) =>
        `import {${[...names$].sort().join(", ")}} from ${JSON.stringify(module$)};`).join("\n")
}

export async function saveDynamicViewInitializersToTs$(updates$: readonly DynamicViewInitializerSourceUpdate$[]) {
    if (!updates$.length) return
    if (!__DEV_TOKEN__) throw new Error("Dynamic View field synchronization requires a local development token")
    const context$ = createMdTsSourceContext$()
    const updatesByFile$ = new Map<string, DynamicViewInitializerSourceUpdate$[]>()
    for (const update$ of updates$) {
        if (update$.form$ !== md_form && !(update$.form$.prototype instanceof md_form)) {
            throw new Error(`${sourceName$(update$.form$)} is not a form`)
        }
        const filePath$ = classSourceFilePath$(update$.form$)
        const fileUpdates$ = updatesByFile$.get(filePath$) ?? []
        if (fileUpdates$.some(candidate$ => candidate$.field_name$ === update$.field_name$)) {
            throw new Error(`Duplicate Dynamic View source update ${sourceName$(update$.form$)}.${update$.field_name$}`)
        }
        fileUpdates$.push(update$)
        updatesByFile$.set(filePath$, fileUpdates$)
    }

    const files$: SaveFile[] = []
    for (const [filePath$, fileUpdates$] of updatesByFile$) {
        const readResult$ = await readAuthoringSource$(filePath$)
        let code$ = formMetadataSource$(readResult$.content, filePath$)
        const imports$: string[] = []
        for (const update$ of fileUpdates$) {
            if (!/^[a-z][a-z0-9_]*\$$/.test(update$.field_name$)) throw new Error(`Invalid Dynamic View field name ${update$.field_name$}`)
            const initializer$ = `function ${update$.field_name$}() {\n    return ${valuePayload$(context$, update$.next$)} as const\n}`
            code$ = replaceSourceFunction$(code$, update$.field_name$, initializer$)
            imports$.push(dynamicViewTypeImports$(filePath$, update$.next$))
        }
        files$.push({
            filePath$: filePath$,
            replacement$: normalizeFormImports$(replaceSourceBlocks$(readResult$.content, [code$]), imports$.join("\n"), filePath$),
            expectedContent$: readResult$.content,
            wholeFile$: true,
        })
    }
    const saved$ = await writeFiles$(files$)
    await saved$.complete$()
}

export async function saveConfigurationToTs(
    configuration$: Md_root,
    tree$: MetadataSaveRows,
    validateFieldType$?: MetadataFieldTypeValidator,
    firstStart$?: FirstStartSource$,
) {
    if (!__DEV_TOKEN__) throw new Error("Save to TypeScript requires a local development token")
    const context$ = createMdTsSourceContext$()
    const {classes$, classByToken$} = createClassSnapshots$(tree$, configuration$)
    const liveClasses$ = classes$.filter(snapshot$ => !snapshot$.row$.marked_deleted$)
    const documents$ = postingBindings$(liveClasses$.map(s$ => s$.class$),
        new Map(liveClasses$.flatMap(s$ => s$.row$.posting_design$ ? [[s$.class$, s$.row$.posting_design$] as const] : [])))
    validateConfigurationSave$(liveClasses$.map(snapshot$ => ({
        class$: snapshot$.class$,
        owner$: snapshot$.owner$?.class$,
        fields$: snapshot$.fields$
            .filter(row$ => !row$.marked_deleted$)
            .map(row$ => row$.md$ as attr_field),
        values$: snapshot$.values$
            .filter(row$ => !row$.marked_deleted$)
            .map(row$ => row$.md$ as md_root),
    })))
    for (const snapshot$ of classes$) {
        if (snapshot$.row$.marked_deleted$) continue
        if (snapshot$.class$.prototype instanceof md_trigger || snapshot$.class$.prototype instanceof md_api_operation) {
            for (const valueRow$ of snapshot$.values$) {
                if (valueRow$.marked_deleted$) continue
                const trigger$ = valueRow$.md$
                if (!(trigger$ instanceof md_trigger || trigger$ instanceof md_api_operation)) throw new Error(`Invalid trigger value in ${sourceName$(snapshot$.class$)}`)
                const eventSource$ = trigger$ instanceof md_trigger ? trigger$.event_source$ : []
                if (!eventSource$ || typeof (eventSource$ as Iterable<unknown>)[Symbol.iterator] !== "function") {
                    throw new Error(`${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.event_source$ is not a type list`)
                }
                const eventSourceTypes$ = [...eventSource$ as Iterable<{readonly value$: Md_root}>]
                    .map(sourceRow$ => sourceRow$.value$)
                const owner$ = trigger$ instanceof md_trigger ? triggerOwnerFromValueRow$(valueRow$, configuration$) : undefined
                const kind$ = triggerKind$(trigger$)
                const triggerSites$ = [...(trigger$ instanceof md_api_operation ? trigger$.service$.sites$ : trigger$.sites$)].map(row$ => row$.value$)
                const siteAwareTrigger$ = kind$ === sys_trigger_type.custom_trigger$ || (trigger$ instanceof md_api_operation) || kind$ === sys_trigger_type.before_view$ ||
                    kind$ === sys_trigger_type.on_user_request$ || kind$ === sys_trigger_type.on_client_application_start$
                const rlsOperation$ = triggerRlsOperation$(kind$)
                const rlsPolicy$ = !!rlsOperation$
                const rlsSelect$ = rlsOperation$ === "SELECT"
                const globalTrigger$ = kind$ === sys_trigger_type.on_client_application_start$ ||
                    kind$ === sys_trigger_type.on_user_request$ ||
                    kind$ === sys_trigger_type.on_configuration_saved$ ||
                    kind$ === sys_trigger_type.on_configuration_pre_policies$ ||
                    kind$ === sys_trigger_type.custom_trigger$ || (trigger$ instanceof md_api_operation) || kind$ === sys_trigger_type.before_view$
                if (globalTrigger$ && owner$) {
                    throw new Error(
                        `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$} ${kind$.description$} ` +
                        `must belong to the configuration trigger group`,
                    )
                }
                if (globalTrigger$ && eventSourceTypes$.length) {
                    throw new Error(
                        `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.event_source$ must be empty for ` +
                        `${kind$.description$}`,
                    )
                }
                if (rlsPolicy$ && !owner$) {
                    throw new Error(
                        `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$} ${kind$.description$} ` +
                        `must belong to one persistent configuration type`,
                    )
                }
                if (rlsPolicy$ && !rlsSelect$ && owner$ &&
                    owner$ !== md_independent_info_register && !(owner$.prototype instanceof md_independent_info_register)) {
                    throw new Error(
                        `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$} ${kind$.description$} ` +
                        `is supported only for an independent information register`,
                    )
                }
                if (!globalTrigger$ && owner$) {
                    if (eventSourceTypes$.length === 0) {
                        if (trigger$ instanceof md_trigger) trigger$.event_source$.addLast({value$: owner$})
                        eventSourceTypes$.push(owner$)
                    } else if (eventSourceTypes$.length !== 1 || eventSourceTypes$[0] !== owner$) {
                        throw new Error(
                            `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.event_source$ must contain only its owner ` +
                            `${sourceName$(owner$)}`,
                        )
                    }
                }
                if (kind$ === sys_trigger_type.custom_trigger$ || (trigger$ instanceof md_api_operation)) {
                    for (const [fieldName$, type$] of [["in_type$", trigger$.in_type$], ["out_type$", trigger$.out_type$]] as const) {
                        if (!classToken$(type$) || !classByToken$.has(type$) || type$.parent_$ !== configuration$ ||
                            type$ === md_memory_object || !(type$.prototype instanceof md_memory_object)) {
                            throw new Error(
                                `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.${fieldName$} ` +
                                `must reference a direct configuration Memory Object`,
                            )
                        }
                    }
                    for (const site$ of triggerSites$) {
                        if (!includesSite$(trigger$.in_type$!, site$) ||
                            !includesSite$(trigger$.out_type$!, site$)) {
                            throw new Error(
                                `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.sites$ contains ` +
                                `${String(site$)} but its input or output type is unavailable for that site`,
                            )
                        }
                    }
                } else if (trigger$.in_type$ !== null || trigger$.out_type$ !== null) {
                    throw new Error(
                        `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.in_type$/out_type$ are allowed only for CustomTrigger or API`,
                    )
                } else if (!siteAwareTrigger$ && triggerSites$.length) {
                    throw new Error(
                        `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.sites$ is allowed only for ` +
                        `CustomTrigger, API, OnUserRequest, or OnClientApplicationStart`,
                    )
                }
                if (kind$ === sys_trigger_type.posting$ || kind$ === sys_trigger_type.undo_posting$) {
                    if (!eventSourceTypes$.length || eventSourceTypes$.some(type$ => !documents$.has(type$ as typeof md_document)))
                        throw new Error(`${trigger$.predefined_name$}: Posting and UndoPosting require a document with a posting binding`)
                }
                for (const source$ of eventSourceTypes$) {
                    if ((kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$) &&
                        !(source$.prototype instanceof md_catalog || source$.prototype instanceof md_document ||
                            source$.prototype instanceof md_characteristic_type_plan || source$.prototype instanceof md_exchange_plan || source$.prototype instanceof md_chart_of_accounts || source$.prototype instanceof md_settings)) {
                        throw new Error(`Object deletion trigger cannot target ${sourceName$(source$)}`)
                    }
                    const sourceToken$ = classToken$(source$)
                    const supportedSource$ = sourceToken$ && (rlsSelect$
                        ? source$ === md_catalog || source$.prototype instanceof md_catalog ||
                            source$ === md_document || source$.prototype instanceof md_document ||
                            source$ === md_enum || source$.prototype instanceof md_enum ||
                            source$ === md_characteristic_type_plan || source$.prototype instanceof md_characteristic_type_plan ||
                            source$ === md_exchange_plan || source$.prototype instanceof md_exchange_plan ||
                            source$ === md_chart_of_accounts || source$.prototype instanceof md_chart_of_accounts ||
                            source$ === md_settings || source$.prototype instanceof md_settings ||
                            isRegisterMetadata$(source$)
                        : rlsPolicy$ ? source$ === md_independent_info_register || source$.prototype instanceof md_independent_info_register
                        : source$ === md_catalog || source$.prototype instanceof md_catalog ||
                            source$ === md_document || source$.prototype instanceof md_document ||
                            source$ === md_characteristic_type_plan || source$.prototype instanceof md_characteristic_type_plan ||
                            source$ === md_exchange_plan || source$.prototype instanceof md_exchange_plan ||
                            source$ === md_chart_of_accounts || source$.prototype instanceof md_chart_of_accounts ||
                            source$ === md_settings || source$.prototype instanceof md_settings ||
                            isRegisterMetadata$(source$))
                    if (!sourceToken$ || source$.parent_$ !== configuration$ || !supportedSource$) {
                        throw new Error(
                            `${sourceName$(snapshot$.class$)}.${trigger$.predefined_name$}.event_source$ contains unavailable type ` +
                            `${classToken$(source$) ? sourceName$(source$) : String(source$)}`,
                        )
                    }
                }
            }
        }
    }
    materializeDynamicViewFields$(classes$, configuration$)
    validateReferences$(classes$, classByToken$, configuration$, validateFieldType$)
    const nearestForm$ = (snapshot$: MetadataClassSnapshot) => {
        let cursor$: MetadataClassSnapshot | undefined = snapshot$
        while (cursor$) {
            if (cursor$.class$ === md_form || cursor$.class$.prototype instanceof md_form) return cursor$
            cursor$ = cursor$.owner$
        }
    }
    // Deleted form files are intentionally left in place: a form module may contain user-authored code
    // outside controlled generated regions, so save must not delete or archive it implicitly.
    const formRoots$ = liveClasses$.filter(snapshot$ =>
        snapshot$.class$ === md_form || snapshot$.class$.prototype instanceof md_form)
    const mainClasses$ = liveClasses$.filter(snapshot$ =>
        snapshot$.class$ !== configuration$ && !nearestForm$(snapshot$))
    const mainEmissionOrder$ = [...mainClasses$].sort((left$, right$) => {
        if (left$.owner$ === right$) return -1
        if (right$.owner$ === left$) return 1
        return liveClasses$.indexOf(left$) - liveClasses$.indexOf(right$)
    })
    const configurationSnapshot$ = classByToken$.get(configuration$)
    if (!configurationSnapshot$) throw new Error("Configuration row is unavailable")
    const mainOwnClasses$ = [configurationSnapshot$, ...mainEmissionOrder$]
    const mdPath$ = configurationFilePath$(configuration$)
    const sourcePrefix$ = mdPath$.slice(0, mdPath$.lastIndexOf("/") + 1)
    const formsDirectory$ = `${sourcePrefix$}forms`
    const formModules$ = new Map<Md_root, string>()
    for (const snapshot$ of liveClasses$) {
        const root$ = nearestForm$(snapshot$)
        if (root$) formModules$.set(snapshot$.class$, formAutoImportModulePath$(`${formsDirectory$}/${formFileName$(sourceName$(root$.class$))}`))
    }
    const triggersDirectory$ = `${sourcePrefix$}triggers`
    const triggerFiles$: SaveFile[] = []
    const triggerImports$: string[] = []
    const triggerValueFieldSources$ = new Map<md_root, ReadonlyMap<string, string>>()
    const triggerSourceNames$ = new Set<string>()
    const triggerFileNames$ = new Set<string>()
    const triggerBlockStart$ = "--<<MD"
    const triggerBlockEnd$ = "--MD>>"
    for (const snapshot$ of mainEmissionOrder$) {
        if (!(snapshot$.class$.prototype instanceof md_trigger || snapshot$.class$.prototype instanceof md_api_operation)) continue
        const committedValues$ = Object.entries(snapshot$.class$.values_$)
        for (const valueRow$ of snapshot$.values$) {
            if (valueRow$.marked_deleted$) continue
            const trigger$ = valueRow$.md$
            if (!(trigger$ instanceof md_trigger || trigger$ instanceof md_api_operation)) throw new Error(`Invalid trigger value in ${sourceName$(snapshot$.class$)}`)
            const storedName$ = trigger$.predefined_name$
            const nameWithoutMarker$ = storedName$.endsWith("$") ? storedName$.slice(0, -1) : storedName$
            const localName$ = nameWithoutMarker$.slice(nameWithoutMarker$.lastIndexOf("$") + 1)
            if (!localName$) throw new Error(`Trigger has no local source name: ${storedName$}`)
            const owner$ = trigger$ instanceof md_trigger ? triggerOwnerFromValueRow$(valueRow$, configuration$) : undefined
            const newSourceName$ = owner$ ? `${sourceName$(owner$)}$${localName$}$` : `${localName$}$`
            if (triggerSourceNames$.has(newSourceName$)) throw new Error(`Duplicate trigger source name ${newSourceName$}`)
            triggerSourceNames$.add(newSourceName$)
            ;(trigger$ as any)[STORE_PATH].predefined_name$ = newSourceName$

            const oldSourceName$ = committedValues$.find(([, candidate$]) => candidate$ === trigger$)?.[0]
            const kind$ = triggerKind$(trigger$)
            const oldKind$ = triggerKindFromManagedSql$(trigger$.handler$) ?? kind$
            const oldFileName$ = triggerSqlFileName$(oldSourceName$ ?? newSourceName$, oldKind$)
            const newFileName$ = triggerSqlFileName$(newSourceName$, kind$)
            if (triggerFileNames$.has(newFileName$)) throw new Error(`Duplicate trigger SQL file ${newFileName$}`)
            triggerFileNames$.add(newFileName$)
            const oldPath$ = `${triggersDirectory$}/${oldFileName$}`
            const newPath$ = `${triggersDirectory$}/${newFileName$}`
            const triggerBlockContent$ = triggerManagedSql$(
                newSourceName$,
                kind$,
                classToken$(trigger$.in_type$) ? sourceName$(trigger$.in_type$) : undefined,
                classToken$(trigger$.out_type$) ? sourceName$(trigger$.out_type$) : undefined,
                owner$ ? sourceName$(owner$) : undefined,
                Number(trigger$.code$),
                (kind$ === sys_trigger_type.before_write$ || kind$ === sys_trigger_type.on_write$ ||
                    kind$ === sys_trigger_type.before_delete$ || kind$ === sys_trigger_type.on_delete$) &&
                triggerRegisterContext$(owner$ ? [owner$] : trigger$ instanceof md_trigger ? [...trigger$.event_source$].map(row$ => row$.value$) : []),
            )
            const createContent$ = kind$ === sys_trigger_type.on_configuration_saved$ || kind$ === sys_trigger_type.on_configuration_pre_policies$
                ? `${triggerBlockStart$}\n${triggerBlockContent$}\n${triggerBlockEnd$}\n`
                : triggerRlsOperation$(kind$)
                    ? `${triggerBlockStart$}\n${triggerBlockContent$}\n${triggerBlockEnd$}\n\n${
                        triggerRlsOperation$(kind$) === "INSERT" ? "WITH CHECK (true);" :
                            triggerRlsOperation$(kind$) === "UPDATE" ? "USING (true)\nWITH CHECK (true);" : "USING (true);"
                    }\n`
                    : `${triggerBlockStart$}\n${triggerBlockContent$}\n${triggerBlockEnd$}\n\n$$\nBEGIN\nEND;\n$$ LANGUAGE plpgsql;\n`
            if (oldSourceName$) {
                triggerFiles$.push({
                    filePath$: oldPath$,
                    newFilePath$: oldPath$ === newPath$ ? undefined : newPath$,
                    replacement$: triggerBlockContent$,
                    replacementFallback$: createContent$,
                    blockStart$: triggerBlockStart$,
                    blockEnd$: triggerBlockEnd$,
                })
            } else {
                triggerFiles$.push({
                    filePath$: newPath$,
                    replacement$: "",
                    createContent$: createContent$,
                })
            }

            const bindingName$ = triggerHandlerBindingName$(newSourceName$)
            triggerImports$.push(`import ${bindingName$} from "./triggers/${newFileName$}?raw";`)
            triggerValueFieldSources$.set(trigger$, new Map([["handler$", `__IS_DEV__ ? ${bindingName$} : ""`]]))
        }
    }
    const mainSource$ = await readAuthoringSource$(mdPath$)
    const templateImports$: string[] = []
    const templateFiles$: SaveFile[] = []
    const newTemplateBindings$ = new Map<Md_root, string>()
    const newReportSchemaBindings$ = new Map<Md_root, string>()
    for (const snapshot$ of mainEmissionOrder$) {
        const type$ = snapshot$.class$
        if (type$.prototype instanceof md_template && snapshot$.row$.is_new$) {
            const name$ = sourceName$(type$)
            if (mainSource$.content.includes("export class " + name$ + " extends ")) continue
            const binding$ = "templateSource_" + type$.code$
            const filename$ = name$ + ".tsdoc.json"
            templateFiles$.push({filePath$: sourcePrefix$ + "templates/" + filename$, replacement$: "", createContent$: JSON.stringify((type$ as typeof md_template).source$(), null, 2) + "\n"})
            templateImports$.push('import ' + binding$ + ' from "./templates/' + filename$ + '?raw";')
            newTemplateBindings$.set(type$, binding$)
            continue
        }
        if (type$.prototype instanceof md_report) {
            const rowAny$ = snapshot$.row$
            const draftSchema$ = rowAny$.skd_schema_draft$
            const name$ = sourceName$(type$)
            const isNewReport$ = Boolean(rowAny$.is_new$) && !mainSource$.content.includes("export class " + name$ + " extends ")
            const isDirtyReport$ = Boolean(rowAny$.skd_schema_dirty$) || draftSchema$ != null
            if (!isNewReport$ && !isDirtyReport$) continue
            const schemaFn$ = (type$ as typeof md_report).schema_json$
            const schemaObj$ = draftSchema$ ?? (typeof schemaFn$ === "function" ? schemaFn$.call(type$) : {})
            const filename$ = name$ + ".skd.json"
            const reportPath$ = sourcePrefix$ + "reports/" + filename$
            const serialized$ = JSON.stringify(schemaObj$ ?? {}, null, 2) + "\n"
            let exists$ = false
            try {
                await readAuthoringSource$(reportPath$)
                exists$ = true
            } catch { exists$ = false }
            if (exists$) {
                const old$ = await readAuthoringSource$(reportPath$)
                templateFiles$.push({filePath$: reportPath$, replacement$: serialized$, expectedContent$: old$.content, wholeFile$: true})
            } else {
                templateFiles$.push({filePath$: reportPath$, replacement$: "", createContent$: serialized$})
            }
            const escapedFilename$ = filename$.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
            const existingImportMatch$ = new RegExp(`import\\s+([A-Za-z0-9_$]+)\\s+from\\s+["']\\.\\/reports\\/${escapedFilename$}\\?raw["']`).exec(mainSource$.content)
            const binding$ = existingImportMatch$ ? existingImportMatch$[1] : "reportSchema_" + String(type$.code$ ?? name$).replace(/[^a-zA-Z0-9_]/g, "_")
            if (!existingImportMatch$) {
                const importLine$ = 'import ' + binding$ + ' from "./reports/' + filename$ + '?raw";'
                templateImports$.push(importLine$)
            }
            newReportSchemaBindings$.set(type$, binding$)
        }
    }
    const authoringSource$ = [...templateImports$, mainSource$.content].join("\n")
    const liveTokens$ = new Set(mainClasses$.map(snapshot$ => snapshot$.class$))
    const newTokens$ = new Set(mainClasses$.filter(snapshot$ => snapshot$.row$.is_new$).map(snapshot$ => snapshot$.class$))
    const exchange$ = new Map(mainClasses$.flatMap(({class$: plan$, row$}) => {
        if (!(plan$.prototype instanceof md_exchange_plan)) return []
        const draft$ = row$.exchange_content$ ?? new ExchangeContentDraft$(plan$ as typeof md_exchange_plan, row$.is_new$)
        return [[sourceName$(plan$), draft$.sourceBinding$(mainSource$.content, liveTokens$, newTokens$)] as const]
    }))
    const mainBody$ = preserveClassExtensions$(mainSource$.content, [
        classToTs(context$, configurationSnapshot$, sourceName$(configuration$), "Configuration", commandChildren$(mainEmissionOrder$)),
        ...mainEmissionOrder$.map(snapshot$ =>
            classToTs(context$, snapshot$, sourceName$(snapshot$.class$), undefined, commandChildren$(mainEmissionOrder$, snapshot$), triggerValueFieldSources$, undefined, undefined, undefined, undefined, newTemplateBindings$.get(snapshot$.class$), undefined, newReportSchemaBindings$.get(snapshot$.class$))),
    ].join("\n\n"), new Map(mainOwnClasses$.map(snapshot$ => [sourceName$(snapshot$.class$), snapshot$.class$.name])), undefined, undefined, exchange$, true)
    const styleSource$ = styleSheet$(mainEmissionOrder$)
    const cssPath$ = sourcePrefix$ + "md-styles.module.css"
    const existingStyleSource$ = mainSource$.content.includes('"./md-styles.module.css"')
    if (existingStyleSource$) {
        const old$ = await readAuthoringSource$(cssPath$)
        templateFiles$.push({filePath$: cssPath$, replacement$: styleSource$, expectedContent$: old$.content, wholeFile$: true})
    } else if (styleSource$) templateFiles$.push({filePath$: cssPath$, replacement$: "", createContent$: styleSource$})
    const styleImports$ = styleSource$ || existingStyleSource$ ? ['import mdStyles$ from "./md-styles.module.css";', 'import mdStylesSource$ from "./md-styles.module.css?raw";', 'import {readCellStyle} from "src/platform/styles/cell-style";'] : []
    const mainCode$ = [
        [generatedImports$(mainBody$, mainOwnClasses$, [], "", false, mdPath$, {targetModules$: formModules$}), ...styleImports$, ...triggerImports$, ...templateImports$].join("\n"),
        mainBody$,
    ].join("\n\n")

    const formFiles$: SaveFile[] = []
    const formExports$: {path$: string, classes$: readonly MetadataClassSnapshot[]}[] = []
    for (const formRoot$ of formRoots$) {
        const group$ = liveClasses$.filter(snapshot$ => nearestForm$(snapshot$) === formRoot$)
        const directChildren$ = group$.filter(snapshot$ => snapshot$.owner$ === formRoot$)
        const emissionOrder$ = [
            ...group$.filter(snapshot$ => snapshot$ !== formRoot$),
            formRoot$,
        ]
        let code$ = emissionOrder$.map(snapshot$ =>
            classToTs(context$,
                snapshot$,
                sourceName$(snapshot$.class$),
                snapshot$ === formRoot$ ? "Form" : undefined,
                snapshot$ === formRoot$ ? directChildren$ : [],
            )).join("\n\n")
        const oldPath$ = `${formsDirectory$}/${formFileName$(formRoot$.class$.name)}`
        const newPath$ = `${formsDirectory$}/${formFileName$(sourceName$(formRoot$.class$))}`
        let previousSource$: string | undefined
        let previousImports$ = ""
        let customSource$ = ""
        if (!formRoot$.row$.is_new$) {
            const source$ = await readAuthoringSource$(oldPath$)
            if (typeof source$.content !== "string") throw new Error(`get-md returned no source content for ${oldPath$}`)
            customSource$ = sourceOutsideMdBlocks$(source$.content)
            previousSource$ = source$.content
            previousImports$ = generatedImports$(formMetadataSource$(previousSource$, oldPath$), group$, mainOwnClasses$,
                relativeModulePath$(oldPath$, mdPath$), true, oldPath$, {originalClasses$: classes$})
            code$ = preserveClassExtensions$(source$.content, code$, new Map(group$.map(snapshot$ => [sourceName$(snapshot$.class$), snapshot$.class$.name])))
        }
        const imports$ = generatedImports$(
            code$ + "\n" + customSource$,
            group$,
            mainOwnClasses$,
            relativeModulePath$(newPath$, mdPath$),
            true,
            newPath$,
            {targetModules$: formModules$},
        )
        formFiles$.push(formRoot$.row$.is_new$
            ? {
                filePath$: newPath$,
                replacement$: imports$,
                createContent$: newFormFile$(imports$, code$, sourceName$(formRoot$.class$), newPath$),
            }
            : {
                filePath$: oldPath$,
                newFilePath$: oldPath$ === newPath$ ? undefined : newPath$,
                replacement$: normalizeFormImports$(replaceSourceBlocks$(previousSource$!, [code$]), imports$, oldPath$, previousImports$),
                expectedContent$: previousSource$,
                wholeFile$: true,
            })
        formExports$.push({path$: newPath$, classes$: [formRoot$]})
    }

    const formsImports$ = formExports$.map(file$ => {
        const fileName$ = file$.path$.slice(file$.path$.lastIndexOf("/") + 1).replace(/\.tsx$/, "")
        const module$ = "./forms/" + fileName$
        return 'import {' + file$.classes$.map(snapshot$ => sourceName$(snapshot$.class$)).join(", ") + '} from "' + module$ + '";'
    })
    const formsValues$ = formExports$.flatMap(file$ => file$.classes$)
    const mdForms$ = [
        ...formsImports$,
        "",
        "export const forms = [",
        ...formsValues$.map(snapshot$ => "    " + sourceName$(snapshot$.class$) + ","),
        "] as const",
    ].join("\n")

    const mdFormsPath$ = sourcePrefix$ + "md-forms.tsx"
    const mdFormsSource$ = await readAuthoringSource$(mdFormsPath$)
    return writeFiles$([
        ...triggerFiles$,
        ...templateFiles$,
        ...formFiles$,
        {filePath$: mdPath$, replacement$: normalizeManagedImports$(replaceSourceBlocks$(authoringSource$, [mainCode$]), mainCode$, mdPath$, 0, authoringSource$), expectedContent$: mainSource$.content, wholeFile$: true},
        {filePath$: mdFormsPath$, replacement$: normalizeManagedImports$(replaceSourceBlocks$(mdFormsSource$.content, [mdForms$]), mdForms$, mdFormsPath$, 0, mdFormsSource$.content), expectedContent$: mdFormsSource$.content, wholeFile$: true},
    ], firstStart$)
}
