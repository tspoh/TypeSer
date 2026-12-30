import {decodeAccountingEnum$, isAccountingEnumType$, metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {unionReferenceTypeByCode$} from "src/platform/metadata/impl-metadata"
import {fieldAppliesToObject$, objectIsFolder$} from "src/platform/metadata/hierarchy"
import {objectCapabilities$} from "./live-capabilities"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {standardAttributeName$, standardAttributeIds, type Guid, STORE_PATH} from "src/platform/core/constants"
import {metadataFieldId$} from "src/platform/metadata/metadata"
import {fetchAny, fetchPost} from "src/platform/core/helpers"
import type {DollarKey} from "src/platform/core/constants"
import type {
    Sys_ui_operation_message,
    Sys_ui_operation_result,
} from "src/platform/ui/contracts/types-ui-events"
import {
    attr_collection_list,
    attr_table,
    attr_tree,
    md_object,
    md_blob,
    sys_mime_type,
    md_persistent,
    md_ref_union, md_scalar_ref_union, type Md_union, type Md_root,
    md_temporal,
    q_persistent_get_api_req,
    q_persistent_get_api_res,
    q_persistent_save_api_req,
    q_persistent_save_api_res,
    q_persistent_delete_api_req,
    q_persistent_delete_api_res,
    type attr_field,
    type Md_persistent,
    type PersistentWriteOptions$, type PersistentWriteState$, sys_document_write_mode,
} from "src/platform/metadata/metadata"
import {
    hydrateVersionedRefPresentation$,
    isRef$,
    isReadonlyPersistentReceiver$,
    refKnownVersion$,
    refTarget$,
    strictPersistentGuidForType$,
    strictReferenceGuidForType$,
    type Ref,
    type RefTargetFieldPatch$,
} from "src/platform/runtime/impl-ref"
import {invalidateUI} from "src/platform/runtime/globals"
import {notifyChanged$} from "src/platform/runtime/data-change-notification"
import {normalizeServerTemporalJson$} from "src/platform/runtime/server-temporal-wire"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import {
    applyPreparedReferencePresentations$,
    prepareReferencePresentations$,
    type PreparedReferencePresentations$,
} from "src/platform/runtime/reference-presentation-runtime"
import {decodeOperationMessages$, operationResponseError$} from "src/platform/runtime/operation-messages"
import type {PersistentCharacteristicWrite$} from "src/platform/runtime/characteristic-object-runtime"

type PersistentMetadata$<T extends md_persistent = md_persistent> = Md_persistent & {
    readonly fields_$: Record<DollarKey, attr_field>
    readonly empty_value_$: Ref<T>
    adjust_value$(json?: unknown): T
}

type StrictMetadataType$ = {
    readonly code$?: number
    readonly name$?: string
    readonly fields_$?: Record<DollarKey, attr_field>
    readonly getRef$?: (value$: string) => unknown
}

type StrictDecodedPersistent$<T extends md_persistent> = {
    readonly value$: T
    readonly supplied_fields$: readonly string[]
}

function persistentApiEndpoint$(operation$: "get" | "save") {
    return operation$ === "get" ? "runtime/get_obj" : "runtime/save_obj"
}

function strictResponseData$(response$: Record<string, unknown>, fallback$: string): Record<string, unknown> {
    if (response$.ok !== 1) throw operationResponseError$(response$, fallback$)
    const result$: Record<string, unknown> = {}
    for (const [key$, value$] of Object.entries(response$)) {
        if (key$ === "ok" || key$ === "msg" || key$ === "er" || key$ === "configuration_version") continue
        result$[key$] = value$
    }
    return result$
}

function wireFieldId$(key$: string, path$: string) {
    if (!/^-?[1-9][0-9]*$/.test(key$)) throw new Error(`${path$} contains malformed field id ${key$}`)
    const id$ = Number(key$)
    if (!Number.isSafeInteger(id$)) throw new Error(`${path$} contains out-of-range field id ${key$}`)
    return id$
}

function fieldByWireId$(type$: StrictMetadataType$, id$: number, path$: string) {
    const fields$ = type$.fields_$
    if (!fields$) throw new Error(`${path$} metadata fields are unavailable`)
    let name$: string | undefined
    if (id$ < 0) {
        name$ = standardAttributeName$(id$, fields$)
    } else {
        for (const candidate$ in fields$) {
            if (fields$[candidate$ as DollarKey].code$ !== id$) continue
            name$ = candidate$
            break
        }
    }
    const field$ = name$ ? fields$[name$ as DollarKey] : undefined
    const persistentFieldWithoutDescriptor$ = !!name$ && name$ in {ref$: 1, version$: 1}
    if (!name$ || (!field$ && !persistentFieldWithoutDescriptor$) || field$ && metadataFieldId$(field$) !== id$) {
        throw new Error(`${path$} contains unknown field id ${id$}`)
    }
    return {field$, name$}
}

function decodedMessagePath$(type$: StrictMetadataType$, value$: unknown): readonly string[] | undefined {
    if (!Array.isArray(value$) || !value$.length ||
        value$.some(id$ => typeof id$ !== "number" || !Number.isSafeInteger(id$))) return
    const result$: string[] = []
    let currentType$ = type$
    try {
        for (let index$ = 0; index$ < value$.length; index$++) {
            const {field$, name$} = fieldByWireId$(currentType$, value$[index$], "Server message path")
            result$.push(name$)
            if (index$ + 1 < value$.length) {
                const nextType$ = field$?.value_type$ as StrictMetadataType$ | undefined
                if (!nextType$?.fields_$) return
                currentType$ = nextType$
            }
        }
    } catch {
        return
    }
    return result$
}

function decodedServerMessages$(
    type$: StrictMetadataType$,
    response$: Record<string, unknown>,
): readonly Sys_ui_operation_message[] {
    return decodeOperationMessages$(response$, path$ => decodedMessagePath$(type$, path$))
}

function failedSaveResponse$(
    type$: StrictMetadataType$,
    response$: Record<string, unknown>,
): never {
    throw operationResponseError$(response$, "Save object request failed", path$ => decodedMessagePath$(type$, path$))
}

function strictUnionReference$(type$: Md_union, guid$: unknown, root$: Md_root, path$: string) {
    const target$ = typeof guid$ === "string" && unionReferenceTypeByCode$(type$, parseInt(guid$.slice(-4), 16), root$)
    if (!target$) throw new Error(path$ + " contains a reference with an unknown or ambiguous type suffix")
    strictReferenceGuidForType$(target$, guid$, path$)
}

function strictWireValue$(field$: attr_field, value$: unknown, path$: string, root$: Md_root): unknown {
    if (value$ === null) return value$
    const valueType$ = field$.value_type$ as unknown as StrictMetadataType$ | undefined
    if (!valueType$) return value$
    if (field$ instanceof attr_collection_list) {
        if (!Array.isArray(value$)) throw new Error(`${path$} must be an array`)
        const valueField$ = valueType$.fields_$?.value$
        if (!valueField$) throw new Error(`${path$} collection item metadata is unavailable`)
        return value$.map((item$, index$) => strictWireValue$(valueField$, item$, `${path$}[${index$}]`, root$))
    }
    if (field$ instanceof attr_table || field$ instanceof attr_tree) {
        if (!Array.isArray(value$)) throw new Error(`${path$} must be an array`)
        const rowType$ = field$.value_type$ as unknown as StrictMetadataType$
        const tree$ = field$ instanceof attr_tree
        return value$.map((row$, index$) => {
            const decoded$ = strictObjectJson$(rowType$, row$, `${path$}[${index$}]`, root$, tree$)
            if (!tree$) return decoded$.json$
            const parentPosition$ = (row$ as Record<string, unknown>)[String(standardAttributeIds.parent_id$)]
            if (parentPosition$ !== undefined && parentPosition$ !== null &&
                (typeof parentPosition$ !== "number" || !Number.isSafeInteger(parentPosition$) ||
                    parentPosition$ <= 0 || parentPosition$ > index$)) {
                throw new Error(`${path$}[${index$}] contains an invalid parent row position`)
            }
            return decoded$.json$
        })
    }
    if (field$.value_type$ === md_temporal || field$.value_type$?.prototype instanceof md_temporal) {
        return normalizeServerTemporalJson$(field$.value_type$, value$, path$)
    }
    if ((field$.value_type$ === md_scalar_ref_union || field$.value_type$?.prototype instanceof md_scalar_ref_union) &&
        Array.isArray(value$) && value$.length === 2 && value$[0] === 4) {
        return normalizeServerTemporalJson$(field$.value_type$, value$, path$)
    }
    // Accounting enumerations travel as member IDs, even though sys_enum derives from md_object.
    const enumType$ = field$.value_type$
    if (isAccountingEnumType$(enumType$)) {
        decodeAccountingEnum$(enumType$, value$, path$)
        return value$
    }
    const union$ = field$.value_type$
    if (union$?.prototype instanceof md_ref_union || union$?.prototype instanceof md_scalar_ref_union) {
        if (Array.isArray(value$) && value$.length === 2 && value$[0] === 0) {
            strictUnionReference$(union$ as Md_union, value$[1], root$, path$)
        } else if (union$.prototype instanceof md_ref_union) {
            strictUnionReference$(union$ as Md_union, value$, root$, path$)
        }
        return value$
    }
    const persistentType$ = valueType$ as unknown as Md_persistent
    if (persistentType$ === md_persistent || persistentType$.prototype instanceof md_persistent) {
        if (Array.isArray(value$)) {
            value$.forEach((item$, index$) => {
                if (item$ === null) return
                strictPersistentGuidForType$(persistentType$, item$, `${path$}[${index$}]`)
            })
        } else {
            strictPersistentGuidForType$(persistentType$, value$, path$)
        }
        return value$
    }
    const objectType$ = valueType$ as unknown as typeof md_object
    if (objectType$ !== md_object && !(objectType$.prototype instanceof md_object)) return value$
    if (!valueType$.fields_$) return value$
    if (Array.isArray(value$)) {
        return value$.map((item$, index$) => strictObjectJson$(valueType$, item$, `${path$}[${index$}]`, root$).json$)
    }
    return strictObjectJson$(valueType$, value$, path$, root$).json$
}

function strictObjectJson$(
    type$: StrictMetadataType$,
    json$: unknown,
    path$: string,
    root$: Md_root,
    allowTreeParent$: boolean = false,
): {json$: Record<string, unknown>, suppliedFields$: string[]} {
    if (!json$ || typeof json$ !== "object" || Array.isArray(json$)) throw new Error(`${path$} must be an ID-mode object`)
    const suppliedFields$: string[] = []
    const normalized$: Record<string, unknown> = {}
    for (const [key$, value$] of Object.entries(json$)) {
        if (allowTreeParent$ && key$ === String(standardAttributeIds.parent_id$)) {
            normalized$[key$] = value$
            continue
        }
        const {field$, name$} = fieldByWireId$(type$, wireFieldId$(key$, path$), path$)
        if (suppliedFields$.includes(name$)) throw new Error(`${path$} contains duplicate field identity ${key$}`)
        normalized$[key$] = field$ ? strictWireValue$(field$, value$, `${path$}.${key$}`, root$) : value$
        suppliedFields$.push(name$)
    }
    return {json$: normalized$, suppliedFields$}
}

function strictSaveObjectResponse$<T extends md_persistent>(
    type$: PersistentMetadata$<T>,
    response$: Record<string, unknown>,
    characteristics$?: PersistentCharacteristicWrite$,
): {decoded$: StrictDecodedPersistent$<T>, views$: Record<string, unknown>[], messages$: readonly Sys_ui_operation_message[],
    applyCharacteristics$?: () => void} {
    if (response$.ok !== 1) failedSaveResponse$(type$, response$)
    const responseData$ = strictResponseData$(response$, "Save object request failed")
    const dataFieldId$ = String(q_persistent_save_api_res.fields_$.data$.code$)
    const viewsFieldId$ = String(q_persistent_save_api_res.fields_$.views$.code$)
    const capFieldId$ = String(q_persistent_save_api_res.fields_$.object_capabilities_$.code$)
    const rowCapabilities$ = objectCapabilities$(responseData$[capFieldId$])
    const keys$ = Object.keys(responseData$).filter(key$ => key$ !== capFieldId$)
    const characteristicFieldId$ = characteristics$ ? String(q_persistent_save_api_res.fields_$.characteristics$.code$) : undefined
    if (keys$.length !== (characteristicFieldId$ ? 3 : 2) || !keys$.includes(dataFieldId$) || !keys$.includes(viewsFieldId$) ||
        (characteristicFieldId$ && !keys$.includes(characteristicFieldId$))) {
        throw new Error("Save object response contains unknown or missing field ids")
    }
    const data$ = responseData$[dataFieldId$]
    const viewsJson$ = responseData$[viewsFieldId$]
    if (!data$ || typeof data$ !== "object" || Array.isArray(data$)) {
        throw new Error("Save object response data must be an ID-mode object")
    }
    if (!Array.isArray(viewsJson$)) throw new Error("Save object response views must be an array")
    const views$ = viewsJson$.map((view$, index$) => {
        if (!view$ || typeof view$ !== "object" || Array.isArray(view$)) {
            throw new Error(`Save object response view ${index$} must be an ID-mode object`)
        }
        return view$ as Record<string, unknown>
    })
    const decoded$ = strictPersistentData$(type$, data$ as Record<string, unknown>)
    decoded$.value$.object_capabilities_$ = rowCapabilities$
    return {
        decoded$,
        views$,
        messages$: decodedServerMessages$(type$, response$),
        applyCharacteristics$: characteristics$?.prepare_commit_$(responseData$[characteristicFieldId$!]),
    }
}

function strictPersistentData$<T extends md_persistent>(
    type$: PersistentMetadata$<T>,
    data$: Record<string, unknown>,
): StrictDecodedPersistent$<T> {
    const {json$, suppliedFields$} = strictObjectJson$(type$, data$, type$.name$ || "Persistent object", metadataTypeRoot$(type$))
    if (!suppliedFields$.some(name$ => name$ in {ref$: 1})) throw new Error("Persistent response has no ref field")
    if (!suppliedFields$.some(name$ => name$ in {version$: 1})) throw new Error("Persistent response has no version field")
    return {value$: type$.adjust_value$(json$), supplied_fields$: suppliedFields$}
}

function strictGetObjectResponse$<T extends md_persistent>(
    type$: PersistentMetadata$<T>,
    response$: Record<string, unknown>,
): {decoded$: StrictDecodedPersistent$<T>, presentations$: PreparedReferencePresentations$} {
    const responseData$ = strictResponseData$(response$, "Get object request failed")
    const dataFieldId$ = String(q_persistent_get_api_res.fields_$.data$.code$)
    const refsFieldId$ = String(q_persistent_get_api_res.fields_$.refs$.code$)
    const capFieldId$ = String(q_persistent_get_api_res.fields_$.object_capabilities_$.code$)
    const keys$ = Object.keys(responseData$).filter(key$ => key$ !== capFieldId$)
    if (keys$.length !== 2 || !keys$.includes(dataFieldId$) || !keys$.includes(refsFieldId$)) {
        throw new Error("Get object response contains unknown or missing field ids")
    }
    const data$ = responseData$[dataFieldId$]
    if (!data$ || typeof data$ !== "object" || Array.isArray(data$)) {
        throw new Error("Get object response data must be an ID-mode object")
    }
    const decoded$ = strictPersistentData$(type$, data$ as Record<string, unknown>)
    decoded$.value$.object_capabilities_$ = objectCapabilities$(responseData$[capFieldId$])
    const presentations$ = prepareReferencePresentations$(responseData$[refsFieldId$], type$, "Get object")
    return {decoded$, presentations$}
}

function decodedPatches$<T extends md_persistent>(decoded$: StrictDecodedPersistent$<T>) {
    const storage$ = decoded$.value$[STORE_PATH] as Record<string, unknown>
    return decoded$.supplied_fields$.map<RefTargetFieldPatch$>(name$ => Object.hasOwn(storage$, name$)
        ? {name$, value$: storage$[name$]}
        : {name$, delete$: true})
}

function patchObjectStorage$(
    value$: md_persistent, patches$: readonly RefTargetFieldPatch$[],
    sentFields$: ReadonlyMap<string, string | BlobValue$ | undefined>,
) {
    const storage$ = value$[STORE_PATH] as Record<string, unknown>
    const currentJson$ = value$.toJSON("0") as Record<string, unknown>
    for (const patch$ of patches$) {
        if (!(patch$.name$ in {ref$: 1, version$: 1})) {
            const field$ = value$.metadata_$.fields_$[patch$.name$ as DollarKey]
            const sent$ = sentFields$.get(patch$.name$)
            const current$ = storage$[patch$.name$]
            if (sent$ instanceof BlobValue$) {
                if (!(current$ instanceof BlobValue$) || current$.version$ !== sent$.version$ ||
                    current$.pending_data$ !== sent$.pending_data$ || current$.mime$ !== sent$.mime$) {
                    // Bytes are immutable and absent from JSON. Keep a later selection/clear,
                    // rebased on the committed generation so the next write can submit it.
                    if (current$ instanceof BlobValue$ && patch$.value$ instanceof BlobValue$) {
                        const saved$ = patch$.value$
                        storage$[patch$.name$] = new BlobValue$(saved$.version$, saved$.owner$, saved$.field_id$,
                            current$.pending_data$ ?? null, current$.mime$, saved$.publication_context$)
                    }
                    continue
                }
            } else if (JSON.stringify(currentJson$[String(metadataFieldId$(field$))]) !== sent$) {
                // A root field owns its complete embedded/collection value. Do not replace
                // a later nested edit with the server's earlier candidate.
                continue
            }
        }
        if (patch$.delete$) delete storage$[patch$.name$]
        else storage$[patch$.name$] = patch$.value$
    }
}

function admitRefTargetPatches$<T extends md_persistent>(
    ref$: Ref<T>, decoded$: StrictDecodedPersistent$<T>,
) {
    return hydrateVersionedRefPresentation$(ref$, decoded$.value$.version$, decodedPatches$(decoded$))
}

async function editLockRequest$(type$: Md_root, request$: Record<string, unknown>) {
    const response$ = await fetchPost<Record<string, unknown>>("runtime/edit_lock",request$,configurationRequestContext$(type$))
    return strictResponseData$(response$,"Edit lock request failed")
}

export async function lockDataForEdit_$(type$: Md_root, key$: string | Record<string, unknown>, formId$: string, version$?: number) {
    const info$ = await editLockRequest$(type$, {operation:"lock",form_id:formId$,type_id:"1" + (type$.code$ & 0xffff).toString(16).padStart(4,"0"),
        key:key$, ...(version$ === undefined ? {} : {version:version$})})
    if (info$.locked !== true) throw new Error("Edit lock was not acquired")
}

export async function unlockDataForEdit_$(type$: Md_root, formId$: string) {
    await editLockRequest$(type$,{operation:"unlock",form_id:formId$})
}

export async function renewEditLocks_$(type$: Md_root, formId$: string) {
    await editLockRequest$(type$,{operation:"renew",form_id:formId$})
}

export async function persistentObjectDelete$(this: md_persistent): Promise<Sys_ui_operation_result> {
    if (isReadonlyPersistentReceiver$(this)) throw new Error("Deletion requires an editable persistent object")
    const type$ = this.metadata_$ as unknown as PersistentMetadata$
    if (isRef$(this) || !isRef$(this.ref$) || this.ref$.ref_guid_$ === type$.empty_value_$.ref_guid_$) {
        throw new Error("Deletion requires a loaded persistent object")
    }
    const ref$ = this.ref$
    const guid$ = strictPersistentGuidForType$(type$, ref$.ref_guid_$, "Deleted object reference")
    const request$ = q_persistent_delete_api_req.adjust_value$({object_ref$: ref$, expected_version$: this.version$})
    const wire$ = {
        [q_persistent_delete_api_req.fields_$.object_ref$.code$]: guid$,
        // Zero is a valid stored version. The strict command envelope must retain it.
        [q_persistent_delete_api_req.fields_$.expected_version$.code$]: request$.expected_version$,
    }
    const response$ = await fetchPost<Record<string, unknown>>("runtime/delete_obj", wire$, configurationRequestContext$(type$))
    const data$ = strictResponseData$(response$, "Delete object request failed")
    const refId$ = String(q_persistent_delete_api_res.fields_$.object_ref$.code$)
    const removedId$ = String(q_persistent_delete_api_res.fields_$.removed$.code$)
    if (Object.keys(data$).length !== 2 || data$[refId$] !== guid$ || typeof data$[removedId$] !== "boolean") {
        throw new Error("Delete object response contains invalid identity or fields")
    }
    // Notify even an idempotent retry: other open Views may still cache the removed row.
    await notifyChanged$(ref$)
    return {messages$: decodedServerMessages$(type$, response$)}
}

export async function persistentReferenceGetObject$<T extends md_persistent>(this: Ref<T>, retry$ = false): Promise<T | undefined> {
    const type$ = this.metadata_$ as unknown as PersistentMetadata$<T>
    const expectedGuid$: Guid = strictPersistentGuidForType$(type$, this.ref_guid_$, "Requested object reference")
    const request$ = q_persistent_get_api_req.adjust_value$({object_ref$: this})
    const response$ = await fetchPost<Record<string, unknown>>(persistentApiEndpoint$("get"), request$.toJSON("0"), configurationRequestContext$(type$))
    const {decoded$, presentations$} = strictGetObjectResponse$(type$, response$)
    const loadedRef$ = decoded$.value$.ref$
    if (!isRef$(loadedRef$) || loadedRef$.ref_guid_$ !== expectedGuid$) {
        throw new Error("Get object response reference does not match the request")
    }
    if (decoded$.value$.version$ < refKnownVersion$(this)) {
        if (refTarget$(this).version$ < refKnownVersion$(this)) {
            if (retry$) throw new Error("Get object response is older than the known reference presentation")
            return persistentReferenceGetObject$.call(this, true) as Promise<T | undefined>
        }
        const fresh$ = type$.adjust_value$(refTarget$(this).toJSON("0"))
        fresh$.object_capabilities_$ = decoded$.value$.object_capabilities_$
        return fresh$
    }
    applyPreparedReferencePresentations$(presentations$)
    admitRefTargetPatches$(this, decoded$)
    return decoded$.value$
}

/** Copy the JSON value at submission. JSON.stringify alone silently drops or coerces invalid members. */
function snapshotWriteParams$(value$: unknown, ancestors$ = new Set<object>()): unknown {
    if (value$ === null || typeof value$ === "string" || typeof value$ === "boolean" || Number.isFinite(value$)) return value$
    if (typeof value$ !== "object" || ancestors$.has(value$)) throw new TypeError("Save params must be an acyclic JSON value")
    const array$ = Array.isArray(value$)
    const prototype$ = Object.getPrototypeOf(value$)
    if ((!array$ && prototype$ !== null && Object.getPrototypeOf(prototype$) !== null) ||
        Object.getOwnPropertySymbols(value$).length || (array$ && Object.keys(value$).length !== value$.length)) {
        throw new TypeError("Save params must contain only JSON objects and arrays")
    }
    ancestors$.add(value$)
    const copy$ = array$ ? Array.from(value$, item$ => snapshotWriteParams$(item$, ancestors$)) :
        Object.fromEntries(Object.entries(value$).map(([key$, item$]) => [key$, snapshotWriteParams$(item$, ancestors$)]))
    ancestors$.delete(value$)
    return copy$
}

export function persistentObjectWrite$(this: md_persistent,
    state$: PersistentWriteState$,
    input$?: PersistentWriteOptions$ | PersistentCharacteristicWrite$, source$?: "form"): Promise<Sys_ui_operation_result> {
    if (isReadonlyPersistentReceiver$(this)) throw new Error("Writing requires an editable persistent object")
    const options$: PersistentWriteOptions$ | undefined =
        input$ && (input$ as PersistentCharacteristicWrite$).changes$ !== undefined
            ? {characteristics$: input$ as PersistentCharacteristicWrite$}
            : input$ as PersistentWriteOptions$ | undefined
    const mode$ = options$?.document_write_mode$
    if (state$.pending_write$) {
        if (mode$ !== state$.pending_write$.mode$) return Promise.reject(new Error("Another write command is in progress."))
        return state$.pending_write$.request$
    }
    const pending$ = performPersistentObjectWrite$.call(this, state$, options$, source$)
    state$.pending_write$ = {request$: pending$, mode$}
    // Both branches release ownership; a rejected continuation must not become unhandled.
    void pending$.then(() => {delete state$.pending_write$}, () => {delete state$.pending_write$})
    return pending$
}

async function performPersistentObjectWrite$(this: md_persistent, state$: {creation_key$?: string},
    options$?: PersistentWriteOptions$, source$?: "form"): Promise<Sys_ui_operation_result> {
    const {params$, characteristics$, document_write_mode$: mode$} = options$ ?? {}
    let code$: string | undefined
    if (mode$ !== undefined) {
        if (mode$ === sys_document_write_mode.save$) code$ = "save"
        else if (mode$ === sys_document_write_mode.post$) code$ = "post"
        else if (mode$ === sys_document_write_mode.undo$) code$ = "undo"
        else throw new TypeError("Invalid document write mode")
    }
    const type$ = this.metadata_$ as unknown as PersistentMetadata$<md_persistent>
    const typeRef$ = type$.empty_value_$
    if (!isRef$(typeRef$)) throw new Error("Persistent object type has no empty reference")
    const serializedObject$ = this.toJSON("0")
    if (typeof serializedObject$ !== "object" || serializedObject$ === null || Array.isArray(serializedObject$)) {
        throw new Error("Persistent object must serialize to an ID-mode object")
    }
    const objectData$ = Object.fromEntries(Object.entries(serializedObject$))
    const expectedRef$ = this.ref$
    if (!isRef$(expectedRef$)) throw new Error("Editable persistent object has no typed reference")
    const isCreation$ = expectedRef$.ref_guid_$ === typeRef$.ref_guid_$
    if (isCreation$) state$.creation_key$ ??= crypto.randomUUID()
    const request$ = {
        [String(q_persistent_save_api_req.fields_$.object_type$.code$)]: typeRef$.ref_guid_$,
        [String(q_persistent_save_api_req.fields_$.data$.code$)]: objectData$,
        [String(q_persistent_save_api_req.fields_$.views$.code$)]: [],
        [String(q_persistent_save_api_req.fields_$.creation_key$.code$)]: isCreation$ ? state$.creation_key$ : null,
        ...(characteristics$ ? {[String(q_persistent_save_api_req.fields_$.characteristics$.code$)]: characteristics$.changes$} : {}),
        ...(params$ === undefined ? {} : {[String(q_persistent_save_api_req.fields_$.params$.code$)]: snapshotWriteParams$(params$)}),
        ...(code$ === undefined ? {} : {[String(q_persistent_save_api_req.fields_$.document_write_mode$.code$)]: code$}),
    }
    const operations$: {field_id: number, clear: boolean, mime?: Guid}[] = []
    const multipart$ = new FormData()
    const sentFields$ = new Map<string, string | BlobValue$ | undefined>()
    for (const name$ in type$.fields_$) {
        const field$ = type$.fields_$[name$ as DollarKey]
        const valueType$ = field$.value_type$
        if (valueType$ !== md_blob && !(valueType$?.prototype instanceof md_blob)) {
            const id$ = String(metadataFieldId$(field$))
            sentFields$.set(field$.name$, JSON.stringify(objectData$[id$]))
            if (source$ === "form" && !fieldAppliesToObject$(field$, type$, objectIsFolder$(this))) delete objectData$[id$]
            continue
        }
        delete objectData$[String(field$.code$)]
        const value$ = (this as unknown as Record<string, unknown>)[field$.name$]
        if (!(value$ instanceof BlobValue$)) throw new Error("Blob field is not materialized")
        sentFields$.set(field$.name$, value$)
        if (!value$.changed$ || source$ === "form" && !fieldAppliesToObject$(field$, type$, objectIsFolder$(this))) continue
        const operation$: typeof operations$[number] = {field_id: field$.code$, clear: value$.pending_data$ === null}
        if (value$.pending_data$) {
            const knownMime$ = Object.values(sys_mime_type.values_$).find(mime$ => mime$ instanceof sys_mime_type && mime$.content_type$ === value$.pending_data$!.type)
            operation$.mime = value$.mime$ ?? (knownMime$ && isRef$(knownMime$) ? knownMime$.ref_guid_$ : undefined)
            multipart$.append(String(field$.code$), value$.pending_data$)
        }
        operations$.push(operation$)
    }
    let response$: Record<string, unknown>
    if (operations$.length) {
        multipart$.append("request", JSON.stringify(request$))
        multipart$.append("blobs", JSON.stringify(operations$))
        response$ = await fetchAny<Record<string, unknown>>("runtime/save_obj_with_blobs", {method: "POST", body: multipart$}, configurationRequestContext$(type$))
    } else {
        response$ = await fetchPost<Record<string, unknown>>(persistentApiEndpoint$("save"), request$, configurationRequestContext$(type$))
    }
    const {decoded$, views$, messages$, applyCharacteristics$} = strictSaveObjectResponse$(type$, response$, characteristics$)
    if (views$.length !== 0) {
        throw new Error(`Save object response contains ${views$.length} View results instead of 0`)
    }
    const savedRef$ = decoded$.value$.ref$
    if (!isRef$(savedRef$)) throw new Error("Saved persistent object has no reference")
    if (!isCreation$ && savedRef$.ref_guid_$ !== expectedRef$.ref_guid_$) {
        throw new Error("Saved persistent object reference does not match the request")
    }
    const patches$ = decodedPatches$(decoded$)
    admitRefTargetPatches$(savedRef$, decoded$)
    patchObjectStorage$(this, patches$, sentFields$)
    this.object_capabilities_$ = decoded$.value$.object_capabilities_$
    applyCharacteristics$?.()
    // Committed write completion is independent of consumer refresh completion.
    const notifications_settled_$ = notifyChanged$(savedRef$).catch(error$ => {
        console.error("The object was saved, but client notification failed", error$)
    })
    invalidateUI()
    return {messages$, notifications_settled_$}
}
