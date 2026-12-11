import {fetchAny, valuesIncludingInherited} from "src/platform/core/helpers"
import {characteristicTypeChoices$, metadataTypeByCode$, metadataTypeRoot$} from "src/platform/metadata/impl-attr"
import {isRef$, strictPersistentGuidForType$, type Ref} from "src/platform/runtime/impl-ref"
import {
    attr_ref, attr_standard, md_boolean, md_catalog, md_characteristic_type_plan, md_document, md_enum, md_number, md_persistent, md_root,
    md_string, md_temporal, metadataFieldId$, sys_any_scalar_ref_union, sys_characteristic_definition_ref,
    sys_ui_characteristic_value_draft, type attr_field, type Md_catalog, type Md_document, type Md_persistent, type Md_root,
} from "src/platform/metadata/metadata"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {applyPreparedReferencePresentations$, prepareReferencePresentations$} from "src/platform/runtime/reference-presentation-runtime"
import {materializeServerTypeValue$} from "src/platform/runtime/server-value-runtime"

type CharacteristicValueWire$ = null | readonly [0, string] | readonly [1, 0 | 1] | readonly [2, number]
    | readonly [3 | 4, string]
type CharacteristicChangeWire$ = {readonly "1": string; readonly "2": CharacteristicValueWire$; readonly "3": string | null}

export type PersistentCharacteristicWrite$ = {
    readonly changes$: readonly CharacteristicChangeWire$[]
    readonly prepare_commit_$: (data$: unknown) => () => void
}

type CharacteristicReadEntry$ = {
    readonly ref$: string
    readonly title$: string
    readonly value_type$: Md_root
    readonly value$: sys_ui_characteristic_value_draft["value$"]
    readonly choices_type$: Md_catalog | null
    readonly token$: string | null
}

type CharacteristicEntry$ = Omit<CharacteristicReadEntry$, "value$"> & {
    readonly draft$: sys_ui_characteristic_value_draft
    readonly baseline$: string
}

function characteristicRecord$(value$: unknown, fields$: number): Record<string, unknown> {
    if (!value$ || typeof value$ !== "object" || Array.isArray(value$) || Object.keys(value$).length !== fields$) {
        throw new Error("Invalid characteristic record")
    }
    const record$ = value$ as Record<string, unknown>
    for (let id$ = 1; id$ <= fields$; id$++) {
        if (!Object.hasOwn(record$, String(id$))) throw new Error("Invalid characteristic field id")
    }
    return record$
}

function characteristicToken$(value$: unknown) {
    if (value$ !== null && typeof value$ !== "string") throw new Error("Invalid characteristic concurrency token")
    return value$
}

function characteristicValueFromWire$(type$: Md_root, value$: unknown, root$: Md_root) {
    if (value$ === null) return sys_any_scalar_ref_union.adjust_value$(null)
    if (!Array.isArray(value$) || value$.length !== 2) throw new Error("Invalid characteristic value")
    const [tag$, payload$] = value$
    if (type$.prototype instanceof md_persistent && tag$ === 0) {
        const target$ = type$ as Md_persistent
        return sys_any_scalar_ref_union.adjust_value$(target$.getRef$(strictPersistentGuidForType$(target$, payload$, "Characteristic value")))
    }
    if (type$.prototype instanceof md_boolean && tag$ === 1 && (payload$ === 0 || payload$ === 1)) {
        return sys_any_scalar_ref_union.adjust_value$(payload$ === 1)
    }
    if (type$.prototype instanceof md_number && tag$ === 2 && typeof payload$ === "number" && Number.isFinite(payload$) ||
        type$.prototype instanceof md_string && tag$ === 3 && typeof payload$ === "string") {
        return sys_any_scalar_ref_union.adjust_value$(payload$)
    }
    if (type$.prototype instanceof md_temporal && tag$ === 4 && typeof payload$ === "string") {
        const value$ = materializeServerTypeValue$(type$, payload$, new Map(), "Characteristic value", root$)
        if (value$ instanceof Date && Number.isFinite(value$.getTime())) return sys_any_scalar_ref_union.adjust_value$(value$)
    }
    throw new Error("Characteristic value does not match its declared type")
}

function characteristicValueToWire$(value$: sys_ui_characteristic_value_draft["value$"]): CharacteristicValueWire$ {
    if (isRef$(value$) && Object.is(value$, value$.metadata_$.empty_value_$)) return null
    return sys_ui_characteristic_value_draft.fields_$.value$.valueToJSON$(value$, "0") as CharacteristicValueWire$
}

export class ObjectCharacteristicValuesDraft$ {
    readonly records_$: Record<string, sys_ui_characteristic_value_draft> = Object.create(null)
    readonly #entries_$ = new Map<string, CharacteristicEntry$>()
    readonly #owner_$: Md_catalog | Md_document
    readonly #root_$: Md_root

    reload_editor_$?: () => Promise<void>

    async discard_changes_$() {
        this.#entries_$.clear()
        for (const key$ of Object.keys(this.records_$)) delete this.records_$[key$]
        await this.reload_editor_$?.()
    }

    constructor(readonly object$: md_catalog | md_document) {
        this.#owner_$ = object$.metadata_$ as unknown as Md_catalog | Md_document
        this.#root_$ = metadataTypeRoot$(this.#owner_$)
    }

    async read_$(kind$: string | null, signal$: AbortSignal, matches$?: Readonly<Record<string, string | null>>) {
        const ref$ = this.object$.ref$
        const empty$ = this.#owner_$.empty_value_$
        if (!isRef$(ref$) || !isRef$(empty$)) throw new Error("Characteristic editor requires a typed object reference")
        const version$ = this.object$.version$
        const response$ = await fetchAny<Record<string, unknown>>("runtime/characteristics", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                "1": empty$.ref_guid_$,
                "2": ref$.ref_guid_$ === empty$.ref_guid_$ ? null : ref$.ref_guid_$,
                "3": kind$,
                ...(matches$ ? {"5": matches$} : {}),
            }),
            signal: signal$,
        }, configurationRequestContext$(this.#owner_$))
        if (response$.ok !== 1) throw operationResponseError$(response$, "Characteristics could not be loaded")
        const rows$ = response$["1"]
        const plan$ = response$["2"]
        const kindFieldId$ = response$["3"]
        const matchIds$ = response$["5"] ?? []
        if (!Array.isArray(matchIds$) || (matchIds$.length && kindFieldId$ === null)) throw new Error("Invalid characteristic scope")
        if (!Array.isArray(rows$)) throw new Error("Characteristics response must contain records")
        const presentations$ = prepareReferencePresentations$(response$["4"], this.#root_$, "Characteristic values")
        if (plan$ === null && kindFieldId$ === null && !rows$.length && !presentations$.patches$.length) {
            return {available$: false, scope_fields$: [], kind_field$: null, entries$: [], presentations$, ref$, version$} as const
        }
        if (typeof plan$ !== "string" || !/^(1)?[0-9a-f]{4}$/.test(plan$)) throw new Error("Invalid characteristic plan id")
        const suffix$ = Number.parseInt(plan$.slice(-4), 16)
        const planType$ = metadataTypeByCode$(suffix$ >= 0x8000 ? suffix$ - 0x10000 : suffix$, md_characteristic_type_plan,
            this.#root_$) as typeof md_characteristic_type_plan
        const allowedTypes$ = characteristicTypeChoices$(planType$.fields_$.type$)
        const fieldIds$ = kindFieldId$ === null ? [] : [kindFieldId$, ...matchIds$]
        if (new Set(fieldIds$).size !== fieldIds$.length) throw new Error("Repeated characteristic scope field")
        const fields$ = valuesIncludingInherited(this.#owner_$.fields_$)
        const scopeFields$ = fieldIds$.map((id$, index$) => {
            const field$ = fields$.find(field$ => metadataFieldId$(field$) === id$)
            if (!Number.isSafeInteger(id$) || !(field$ instanceof attr_ref || field$ instanceof attr_standard) ||
                !(field$.value_type$?.prototype instanceof md_catalog || (index$ > 0 && field$.value_type$?.prototype instanceof md_enum))) {
                throw new Error("Characteristic scope field is unavailable")
            }
            return field$
        })
        if (scopeFields$.length && kind$ === null && rows$.length) throw new Error("Scoped characteristics require a selected kind")
        const seen$ = new Set<string>()
        const entries$ = rows$.map((item$): CharacteristicReadEntry$ => {
            const row$ = characteristicRecord$(item$, 6)
            const ref$ = strictPersistentGuidForType$(planType$, row$["1"], "Characteristic definition")
            if (seen$.has(ref$)) throw new Error("Duplicate characteristic definition")
            seen$.add(ref$)
            if (typeof row$["2"] !== "string" || typeof row$["5"] !== "boolean") throw new Error("Invalid characteristic definition")
            const type$ = metadataTypeByCode$(row$["3"], md_root, this.#root_$)
            if (!allowedTypes$.includes(type$) ||
                ![md_boolean, md_number, md_string, md_temporal, md_persistent].some(base$ => type$.prototype instanceof base$)) {
                throw new Error("Unsupported characteristic value type")
            }
            let choicesType$: Md_catalog | null = null
            if (row$["5"]) {
                const owner$ = (type$ as Md_catalog).fields_$?.owner$
                if (!(type$.prototype instanceof md_catalog) || owner$?.value_type$ !== planType$) {
                    throw new Error("Characteristic choices must be owned by the definition")
                }
                choicesType$ = type$ as Md_catalog
            }
            return {ref$, title$: row$["2"], value_type$: type$, choices_type$: choicesType$,
                value$: characteristicValueFromWire$(type$, row$["4"], this.#root_$), token$: characteristicToken$(row$["6"])}
        })
        return {available$: true, scope_fields$: scopeFields$, kind_field$: scopeFields$[0] ?? null, entries$, presentations$, ref$, version$} as const
    }

    receive_$(result$: Awaited<ReturnType<ObjectCharacteristicValuesDraft$["read_$"]>>) {
        if (!Object.is(result$.ref$, this.object$.ref$) || result$.version$ !== this.object$.version$) return
        for (const entry$ of result$.entries$) {
            const previous$ = this.#entries_$.get(entry$.ref$)
            if (previous$ && this.changed_$(previous$) && previous$.value_type$ !== entry$.value_type$) {
                throw new Error(`The type of ${entry$.title$} changed while it was being edited`)
            }
        }
        applyPreparedReferencePresentations$(result$.presentations$)
        return result$.entries$.map(entry$ => {
            const {value$, ...info$} = entry$
            const previous$ = this.#entries_$.get(entry$.ref$)
            const draft$ = this.records_$[entry$.ref$] ??= sys_ui_characteristic_value_draft.adjust_value$({
                definition$: sys_characteristic_definition_ref.adjust_value$(entry$.ref$, this.#root_$),
            }, this.#root_$)
            draft$.choices_type$ = entry$.choices_type$
            const edited$ = previous$ && this.changed_$(previous$)
            if (!edited$) draft$.value$ = value$
            const next$: CharacteristicEntry$ = {
                ...info$, draft$,
                token$: edited$ ? previous$.token$ : entry$.token$,
                baseline$: edited$ ? previous$.baseline$ : JSON.stringify(characteristicValueToWire$(value$)),
            }
            this.#entries_$.set(entry$.ref$, next$)
            return next$
        })
    }

    #value_$(entry$: CharacteristicEntry$) {
        return characteristicValueToWire$(entry$.draft$.value$)
    }

    private changed_$(entry$: CharacteristicEntry$) {
        return JSON.stringify(this.#value_$(entry$)) !== entry$.baseline$
    }

    write_$(signal$: AbortSignal): PersistentCharacteristicWrite$ | undefined {
        const sent$ = [...this.#entries_$.values()].filter(entry$ => this.changed_$(entry$)).map(entry$ => ({
            entry$, value$: this.#value_$(entry$),
        }))
        if (!sent$.length) return
        return {
            changes$: sent$.map(({entry$, value$}) => ({"1": entry$.ref$, "2": value$, "3": entry$.token$})),
            prepare_commit_$: data$ => {
                if (!Array.isArray(data$) || data$.length !== sent$.length) throw new Error("Invalid saved characteristic records")
                const saved$ = sent$.map(({entry$, value$: requested$}, index$) => {
                    const record$ = characteristicRecord$(data$[index$], 3)
                    if (record$["1"] !== entry$.ref$) throw new Error("Saved characteristic definition does not match its request")
                    const value$ = characteristicValueFromWire$(entry$.value_type$, record$["2"], this.#root_$)
                    return {entry$, value$, requested$, token$: characteristicToken$(record$["3"])}
                })
                return () => {
                    if (signal$.aborted) return
                    for (const {entry$, value$, requested$, token$} of saved$) {
                        const current$ = this.#entries_$.get(entry$.ref$) ?? entry$
                        if (JSON.stringify(this.#value_$(current$)) === JSON.stringify(requested$)) current$.draft$.value$ = value$
                        this.#entries_$.set(entry$.ref$, {...current$, token$: token$,
                            baseline$: JSON.stringify(characteristicValueToWire$(value$))})
                    }
                }
            },
        }
    }
}
