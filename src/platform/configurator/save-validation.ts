import {validateDocumentNumerator$, validateNumerator$} from "src/platform/configurator/document-numbering";
import {documentRecordModes$} from "src/platform/metadata/document-records"
import {commandGroup$, validateCommand$} from "src/platform/metadata/configuration-commands"
import {cellStyleDeclarations} from "src/platform/styles/cell-style"
import {validateMainFormSites$} from "src/platform/configurator/site-policy";
import {fieldAppliesToObject$, folderCatalog$, referenceChoiceAttribute$} from "src/platform/metadata/hierarchy"
import {sys_attribute_use, ui_enum_folders_and_items, md_form} from "src/platform/metadata/metadata"
import {md_api_operation} from "src/platform/metadata/api-service";
import {planIdentityCodes$} from "src/platform/configurator/source-authoring";
import {validateFieldIndexing$} from "src/platform/configurator/field-indexing";
import {effectiveNumberQualifiers$} from "src/platform/metadata/impl-metadata";
import {parseNumberFormat$, temporalFormat$} from "src/platform/core/format";
import {assertRepresentationField$, effectivePresentationTemplate$, isRepresentationField$} from "src/platform/runtime/reference-presentation-policy";
import {STORE_PATH, standardAttributeIds} from "src/platform/core/constants";
import {validateChoicePolicy$} from "src/platform/runtime/choice-parameters";
import {validateExchangeNodeFields$} from "src/platform/metadata/exchange-plan"
import {validateIndependentInfoRegister$} from "src/platform/metadata/independent-info-register";
import {validateRecorderRegister$} from "src/platform/metadata/recorder-register";
import {validateChartOfAccounts$} from "src/platform/metadata/accounting-register";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {
    attr_data_path,
    attr_event,
    attr_field,
    validateRequiredField$,
    attr_standard,
    attr_unknown,
    md_catalog,
    md_blob,
    md_command_group,
    md_document_numerator,
    md_document,
    md_enum,
    md_settings,
    md_site,
    md_characteristic_type_plan,
    md_chart_of_accounts,
    md_object,
    md_persistent,
    md_trigger,
    type Md_root,
    md_root,
    md_string,
    md_style, md_command,
    md_boolean,
    md_number,
    md_temporal,
    sys_command_group,
    sys_integer,
    sys_uuid,
} from "src/platform/metadata/metadata";
import {
    compactPredefinedRef$,
    MAX_CONFIGURATION_TYPE_CODE$,
    metadataGuidWithType$,
    metadataTypeHex$,
} from "src/platform/core/guid";
import {isRef$, persistentGuid$, type Ref} from "src/platform/runtime/impl-ref";

function metadataTypeName(type: Md_root) {
    return type.name$ || type.name
}

type ConfiguratorIdentitySnapshot = {
    readonly class$: Md_root
    readonly owner$?: Md_root
    readonly fields$: readonly attr_field[]
    readonly values$: readonly md_root[]
}

function isPersistentClass$(class$: Md_root) {
    return class$ === md_persistent || class$.prototype instanceof md_persistent
}

function isStandardField$(field$: attr_field) {
    const role$ = field$.metadata_$ as unknown as Md_root
    const standardId$ = standardAttributeIds[field$.name$ as keyof typeof standardAttributeIds]
    return standardId$ !== undefined && (field$.code$ === 0 || field$.code$ === standardId$) ||
        role$ === attr_standard || role$.prototype instanceof attr_standard
}

function isStructuralDataPathField$(field$: attr_field) {
    const rootType$ = field$.value_type$
    return field$ instanceof attr_data_path && !!rootType$ &&
        (rootType$ === md_root || rootType$.prototype instanceof md_object)
}

function isPostgresRuntimeOnlyField$(field$: attr_field) {
    return field$ instanceof attr_unknown || field$ instanceof attr_event ||
        field$ instanceof attr_data_path && !isStructuralDataPathField$(field$)
}

/** Validate active descriptors, including inherited fields, before either source or PG publication. */
export function validateRequiredStandardFields$(owner$: Md_root, fields$ = valuesIncludingInherited(owner$.fields_$ ?? {})) {
    for (const field$ of fields$) {
        if (field$.value_type$ === sys_uuid && field$.name$ in {description$: 1, code$: 1} && isStandardField$(field$))
            throw new Error(`${metadataTypeName(owner$)}.${field$.name$}: sys_uuid is unavailable for this standard field`)
    }
    validateExchangeNodeFields$(owner$, fields$)
    const required$ = owner$.prototype instanceof md_document ? {code$: 1, date$: 1} :
        owner$.prototype instanceof md_catalog || owner$.prototype instanceof md_enum ||
        owner$.prototype instanceof md_characteristic_type_plan ? {description$: 1} :
        owner$.prototype instanceof md_chart_of_accounts ? {code$: 1, description$: 1, account_type$: 1, off_balance$: 1} : {}
    const names$ = new Set(fields$.map(field$ => field$.name$))
    const missing$ = Object.keys(required$).filter(name$ => !names$.has(name$))
    if (missing$.length) throw new Error(`${metadataTypeName(owner$)}: missing required standard fields: ${missing$.join(", ")}. Declare them in instanceFields$ before saving the configuration.`)
}

export function validateRepresentationFields$(owner$: Md_root, fields$: readonly attr_field[]) {
    const template$ = effectivePresentationTemplate$(owner$)
    if (folderCatalog$(owner$)) {
        for (const {field$, settings$} of template$) {
            if (settings$.optional$ !== 1 && (!fieldAppliesToObject$(field$, owner$, true) || !fieldAppliesToObject$(field$, owner$, false)))
                throw new Error(`${owner$.name$}.${field$.name$}: a presentation field limited to folders or items must be optional`)
        }
        for (const field$ of fields$) {
            const type$ = field$.value_type$
            if (!type$ || !(type$.prototype instanceof md_blob)) continue
            const sourceType$ = (type$ as typeof md_blob).image_source$
            if (sourceType$ && fields$.some(source$ => source$.value_type$ === sourceType$ &&
                [true, false].some(folder$ => fieldAppliesToObject$(field$, owner$, folder$) !== fieldAppliesToObject$(source$, owner$, folder$))))
                throw new Error(`${owner$.name$}.${field$.name$}: the image variant and its source must have the same field scope`)
        }
    }
    if (!(owner$ === md_persistent || owner$.prototype instanceof md_persistent)) return
    let totalBytes$ = 16 // Final UUID tie-breaker.
    let totalKeys$ = 1
    for (const field$ of fields$) {
        if (!isRepresentationField$(owner$, field$)) continue
        assertRepresentationField$(owner$, field$)
        const type$ = field$.value_type$!
        let bytes$: number
        if (type$ === sys_uuid) bytes$ = 24
        else if (type$ === md_string || type$.prototype instanceof md_string) {
            const length$ = (type$ as typeof md_string).length$
            if (!Number.isInteger(length$) || length$ < 1 || length$ > 1024)
                throw new Error(`${metadataTypeName(owner$)}.${field$.name$}: representation string ${metadataTypeName(type$)} must have length$ between 1 and 1024; found ${length$}`)
            bytes$ = length$ * 12 + 16
        } else if (type$ === md_boolean || type$.prototype instanceof md_boolean) bytes$ = 9
        else if (type$ === md_number || type$.prototype instanceof md_number)
            bytes$ = type$ === sys_integer ? 12 : Math.ceil(((type$ as typeof md_number).digit_count$ || 10) / 4) * 2 + 16
        else bytes$ = 16 // Temporal; eligibility was asserted above.
        totalBytes$ += bytes$ + 16
        totalKeys$ += 2
    }
    if (totalBytes$ > 2400 || totalKeys$ > 32) {
        throw new Error(`${metadataTypeName(owner$)}: representation index maximum is ${totalBytes$} bytes / ${totalKeys$} keys; allowed 2400 bytes / 32 keys. Reduce the declared field lengths or the representation fields.`)
    }
    validateFieldIndexing$(owner$, fields$)
}

function collectSystemFieldCodeErrors$(types$: readonly Md_root[], errors$: string[]) {
    for (const type$ of types$) {
        const fieldsByCode$ = new Map<number, attr_field>()
        for (const field$ of valuesIncludingInherited(type$.fields_$ ?? {})) {
            if (isStandardField$(field$) || isPostgresRuntimeOnlyField$(field$)) continue
            const code$ = Number(field$.code$)
            if (!Number.isInteger(code$) || code$ <= 0) {
                errors$.push(`${metadataTypeName(type$)}.${field$.name$} has invalid system field code$ ${field$.code$}`)
                continue
            }
            const existing$ = fieldsByCode$.get(code$)
            if (existing$) {
                errors$.push(
                    `${metadataTypeName(type$)}.${field$.name$} and ${existing$.name$} have duplicate system field code$ ${code$}`,
                )
                continue
            }
            fieldsByCode$.set(code$, field$)
        }
    }
}

export function validateSystemFieldCodes$(types$: readonly Md_root[]) {
    const errors$: string[] = []
    collectSystemFieldCodeErrors$(types$, errors$)
    if (errors$.length) throw new Error(errors$.join("\n"))
}

export function validateConfigurationSave$(
    snapshots$?: readonly ConfiguratorIdentitySnapshot[],
) {
    const errors$: string[] = []
    const systemTypes$: Md_root[] = []
    const materializedTypes$ = [...Object.values(md_root.children)]
    const visitedMaterializedTypes$ = new Set<Md_root>()
    for (let index$ = 0; index$ < materializedTypes$.length; index$++) {
        const type$ = materializedTypes$[index$]
        if (visitedMaterializedTypes$.has(type$)) continue
        visitedMaterializedTypes$.add(type$)
        materializedTypes$.push(...Object.values(type$.children ?? {}))
        if (type$.folder_$ === "sys" || type$.folder_$?.startsWith("sys/")) systemTypes$.push(type$)
    }
    const systemTypeByCode$ = new Map<number, Md_root>()
    for (const type$ of systemTypes$) {
        const code$ = type$.code$
        if (!Number.isInteger(code$)) {
            errors$.push(`${metadataTypeName(type$)} has no integer code`)
            continue
        }
        if (code$ >= 0) {
            errors$.push(`${metadataTypeName(type$)} must have a negative code, found ${code$}`)
            continue
        }
        if (code$ < -0x8000) {
            errors$.push(`${metadataTypeName(type$)} code ${code$} must fit signed 16-bit metadata type range`)
            continue
        }
        const existingType$ = systemTypeByCode$.get(code$)
        if (existingType$) {
            errors$.push(
                `${metadataTypeName(type$)} and ${metadataTypeName(existingType$)} have duplicate code ${code$}`,
            )
            continue
        }
        systemTypeByCode$.set(code$, type$)
    }
    if (!snapshots$) {
        if (errors$.length) throw new Error(errors$.join("\n"))
        return
    }
    collectSystemFieldCodeErrors$(systemTypes$, errors$)
    try {
        const sites$ = snapshots$.filter(row$ => Object.getPrototypeOf(row$.class$) === md_site)
            .flatMap(row$ => row$.values$.filter((value$): value$ is md_site => value$ instanceof md_site))
        validateMainFormSites$(snapshots$, sites$)
    } catch (error$) {
        errors$.push(error$ instanceof Error ? error$.message : String(error$))
    }

    const classAssignments$ = new Map<Md_root, number>()
    const usedClassCodes$ = new Map<number, Md_root>()
    const usedClassTypeHex$ = new Map<string, Md_root>()
    // Codes 1..100 are reserved for future platform identities. Existing assignments remain valid.
    let maxClassCode$ = 100
    for (const type$ of systemTypes$) {
        const code$ = Number(type$.code$)
        if (!Number.isInteger(code$) || code$ < -0x8000 || code$ >= 0) continue
        const hex$ = metadataTypeHex$(code$)
        const existing$ = usedClassTypeHex$.get(hex$)
        if (existing$ && existing$ !== type$) {
            errors$.push(
                `${metadataTypeName(type$)} and ${metadataTypeName(existing$)} have colliding type code ${hex$}`,
            )
            continue
        }
        usedClassTypeHex$.set(hex$, type$)
    }

    const styleNames$ = new Set<string>()
    const availableNumerators$ = new Set(snapshots$.filter(item$ => item$.class$.prototype instanceof md_document_numerator)
        .flatMap(item$ => item$.values$))
    const availableGroups$ = new Set(snapshots$.filter(item$ => item$.class$.prototype instanceof md_command_group)
        .flatMap(item$ => item$.values$))
    for (const snapshot$ of snapshots$) {
        const class$ = snapshot$.class$
        if (class$.prototype instanceof md_command_group) {
            const names$ = new Set<string>()
            for (const value$ of snapshot$.values$) {
                if (!(value$ instanceof md_command_group)) continue
                const name$ = value$.predefined_name$
                if (names$.has(name$)) {
                    errors$.push(`${metadataTypeName(class$)}: duplicate command group name "${name$}"`)
                    break
                }
                names$.add(name$)
            }
        }
        if (class$.prototype instanceof md_style) {
            const name$ = metadataTypeName(class$)
            if (styleNames$.has(name$)) errors$.push(`Style "${name$}" already exists.`)
            styleNames$.add(name$)
            if (!/^[a-z][a-z0-9_]*$/.test(name$)) errors$.push("Invalid style name: " + name$)
            try { cellStyleDeclarations((class$ as typeof md_style).css_text$) }
            catch (error$) { errors$.push(name$ + ": " + String(error$)) }
        }
        try {
            if (class$.prototype instanceof md_document_numerator)
                for (const value$ of snapshot$.values$) if (value$ instanceof md_document_numerator) validateNumerator$(value$)
            if (class$.prototype instanceof md_document) {
                documentRecordModes$(class$ as typeof md_document)
                validateDocumentNumerator$(class$, snapshot$.fields$.find(field$ => field$.name$ === "code$")?.value_type$,
                    (class$ as typeof md_document).codes_periodicity$, availableNumerators$)
            }
            if (class$.prototype instanceof md_command) {
                const command$ = class$ as typeof md_command
                const group$ = commandGroup$(command$)
                if (group$ && group$.metadata_$ !== sys_command_group && !availableGroups$.has(group$))
                    throw new Error(`${metadataTypeName(class$)}: command group "${group$.predefined_name$}" is unavailable`)
                validateCommand$(command$, snapshot$.owner$ ?? class$.parent_$)
            }
            if (class$ === md_number || class$.prototype instanceof md_number) {
                effectiveNumberQualifiers$(class$ as typeof md_number)
                parseNumberFormat$((class$ as typeof md_number).format$)
                parseNumberFormat$((class$ as typeof md_number).edit_format$)
            }
            if (class$ === md_temporal || class$.prototype instanceof md_temporal) {
                temporalFormat$(class$ as typeof md_temporal, (class$ as typeof md_temporal).format$)
                temporalFormat$(class$ as typeof md_temporal, (class$ as typeof md_temporal).edit_format$, true)
            }
            validateRequiredStandardFields$(class$, [...snapshot$.fields$])
            validateChartOfAccounts$(class$, [...snapshot$.fields$])
            validateIndependentInfoRegister$(class$, [...snapshot$.fields$])
            validateRecorderRegister$(class$, [...snapshot$.fields$])
            validateRepresentationFields$(class$, snapshot$.fields$)
            if (class$.prototype instanceof md_form) {
                const form$ = class$ as typeof md_form
                if ((form$.main_folder_form$ || form$.main_folder_choice_form$) && !folderCatalog$(snapshot$.owner$ ?? form$.owner$))
                    throw new Error(`Folder form requires a catalog with folders: ${class$.name$}`)
            }
            for (const field$ of snapshot$.fields$) {
                validateRequiredField$(field$, class$)
                validateChoicePolicy$(field$, class$)
                if (field$.use_for$ && field$.use_for$ !== sys_attribute_use.for_item$ &&
                    (!folderCatalog$(class$) || isStandardField$(field$)))
                    throw new Error(`Attribute use requires an ordinary field in a catalog with folders: ${class$.name$}.${field$.name$}`)
                if (field$.choice_folders_and_items$ && field$.choice_folders_and_items$ !== ui_enum_folders_and_items.auto$ &&
                    !referenceChoiceAttribute$(field$)) throw new Error(`Folder choice requires a reference field: ${class$.name$}.${field$.name$}`)
            }
        } catch (error$) {
            errors$.push(error$ instanceof Error ? error$.message : String(error$))
        }
        if (metadataTypeName(class$).startsWith("a_")) errors$.push(`Class ${metadataTypeName(class$)} uses the reserved runtime prefix a_`)
        const appUserCatalog$ = metadataTypeName(class$) === "app_user" &&
            Object.getPrototypeOf(class$) === md_catalog
        const authoredCode$ = Number(class$.code$)
        const code$ = appUserCatalog$ && authoredCode$ === 0 ? 1 : authoredCode$
        if (!Number.isInteger(code$)) {
            errors$.push(`${metadataTypeName(class$)} has no integer code$`)
            continue
        }
        if (code$ < 0) {
            errors$.push(`${metadataTypeName(class$)} must have a non-negative configuration code$, found ${code$}`)
            continue
        }
        if (code$ > MAX_CONFIGURATION_TYPE_CODE$) {
            errors$.push(`${metadataTypeName(class$)} code$ ${code$} must be below FF00`)
            continue
        }
        if (appUserCatalog$ && code$ !== 1) {
            errors$.push(`Catalog app_user must have reserved code$ 1, found ${code$}`)
            continue
        }
        if (!appUserCatalog$ && code$ === 1) {
            errors$.push(`${metadataTypeName(class$)} cannot use reserved app_user catalog code$ 1`)
            continue
        }
        if (!code$) continue
        const existing$ = usedClassCodes$.get(code$)
        if (existing$) {
            errors$.push(`${metadataTypeName(class$)} and ${metadataTypeName(existing$)} have duplicate code$ ${code$}`)
            continue
        }
        const hex$ = metadataTypeHex$(code$)
        const existingType$ = usedClassTypeHex$.get(hex$)
        if (existingType$ && existingType$ !== class$) {
            errors$.push(
                `${metadataTypeName(class$)} and ${metadataTypeName(existingType$)} have colliding type code ${hex$}`,
            )
            continue
        }
        usedClassCodes$.set(code$, class$)
        usedClassTypeHex$.set(hex$, class$)
        maxClassCode$ = Math.max(maxClassCode$, code$)
        if (appUserCatalog$ && authoredCode$ === 0) classAssignments$.set(class$, 1)
    }

    try {
        const blocked$ = new Set(systemTypes$.map(type$ => Number(type$.code$) & 0xFFFF))
        const planned$ = planIdentityCodes$(snapshots$.map(snapshot$ => ({key$: snapshot$.class$,
            name$: metadataTypeName(snapshot$.class$), code$: Number(snapshot$.class$.code$),
            reserved$: metadataTypeName(snapshot$.class$) === "app_user" && Object.getPrototypeOf(snapshot$.class$) === md_catalog ? 1 : undefined,
        })), 100, MAX_CONFIGURATION_TYPE_CODE$, blocked$)
        for (const [class$, code$] of planned$) classAssignments$.set(class$, code$)
    } catch (error$) { errors$.push(error$ instanceof Error ? error$.message : String(error$)) }

    const fieldAssignments$ = new Map<attr_field, number>()
    for (const snapshot$ of snapshots$) {
        if (Object.getPrototypeOf(snapshot$.class$) === md_settings && snapshot$.values$.length !== 1) {
            errors$.push(`${metadataTypeName(snapshot$.class$)}: Settings requires exactly one value`)
        }
        const usedFieldCodes$ = new Map<number, attr_field>()
        let maxFieldCode$ = 0
        for (const field$ of snapshot$.fields$) {
            if (isStandardField$(field$)) continue
            const code$ = Number(field$.code$)
            const ownerName$ = metadataTypeName(snapshot$.class$)
            if (!Number.isInteger(code$) || code$ < 0) {
                errors$.push(`${ownerName$}.${field$.name$} has invalid code$ ${field$.code$}`)
                continue
            }
            if (!code$) continue
            const existing$ = usedFieldCodes$.get(code$)
            if (existing$) {
                errors$.push(`${ownerName$}.${field$.name$} duplicates field code$ ${code$}`)
                continue
            }
            usedFieldCodes$.set(code$, field$)
            maxFieldCode$ = Math.max(maxFieldCode$, code$)
        }
        try {
            const planned$ = planIdentityCodes$(snapshot$.fields$.filter(field$ => !isStandardField$(field$)).map(field$ => ({
                key$: field$, name$: metadataTypeName(snapshot$.class$) + "." + field$.name$, code$: Number(field$.code$),
            })), 0, 0x7FFFFFFF)
            for (const [field$, code$] of planned$) fieldAssignments$.set(field$, code$)
        } catch (error$) { errors$.push(error$ instanceof Error ? error$.message : String(error$)) }
    }

    const triggerValueAssignments$ = new Map<md_trigger | md_api_operation | md_document_numerator, number>()
    try {
        const entries$ = snapshots$.filter(snapshot$ =>
            snapshot$.class$.prototype instanceof md_trigger || snapshot$.class$.prototype instanceof md_api_operation || snapshot$.class$.prototype instanceof md_document_numerator)
            .flatMap(snapshot$ => snapshot$.values$.map(value$ => {
                if (!(value$ instanceof md_trigger || value$ instanceof md_api_operation || value$ instanceof md_document_numerator))
                    throw new Error(`${metadataTypeName(snapshot$.class$)} contains an invalid operation value`)
                return {key$: value$, name$: metadataTypeName(snapshot$.class$) + "." + value$.predefined_name$, code$: Number(value$.code$)}
            }))
        for (const [value$, code$] of planIdentityCodes$(entries$, 0, 0x7FFFFFFF)) triggerValueAssignments$.set(value$, code$)
    } catch (error$) { errors$.push(error$ instanceof Error ? error$.message : String(error$)) }

    const usedGuids$ = new Map<string, string>()
    for (const snapshot$ of snapshots$) {
        if (!isPersistentClass$(snapshot$.class$)) continue
        const typeCode$ = snapshot$.class$.code$ || classAssignments$.get(snapshot$.class$)
        if (!typeCode$) continue
        for (const value$ of snapshot$.values$) {
            const valueName$ = `${metadataTypeName(snapshot$.class$)}.${(value$ as any)[STORE_PATH]?.predefined_name$ ?? "<value>"}`
            if (!isRef$(value$)) {
                errors$.push(`${valueName$} is not a Ref`)
                continue
            }
            const guid$ = persistentGuid$(value$ as unknown as Ref<md_persistent>)
            if (!guid$) {
                errors$.push(`${valueName$} has an empty ref$`)
                continue
            }
            try {
                compactPredefinedRef$(guid$)
                const serializedGuid$ = metadataGuidWithType$(guid$, typeCode$)
                const existing$ = usedGuids$.get(serializedGuid$)
                if (existing$ && existing$ !== valueName$) {
                    errors$.push(`${valueName$} and ${existing$} have duplicate ref$ ${serializedGuid$}`)
                    continue
                }
                usedGuids$.set(serializedGuid$, valueName$)
            } catch (error$) {
                errors$.push(`${valueName$}: ${error$ instanceof Error ? error$.message : String(error$)}`)
                continue
            }
        }
    }

    if (errors$.length) throw new Error(errors$.join("\n"))

    for (const [class$, code$] of classAssignments$) (class$ as any).code$ = code$
    for (const [field$, code$] of fieldAssignments$) field$.code$ = code$
    for (const [trigger$, code$] of triggerValueAssignments$) trigger$.code$ = code$
}
