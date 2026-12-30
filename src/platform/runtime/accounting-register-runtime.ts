import type {DollarKey} from "src/platform/core/constants"
import {keyNames$} from "src/platform/core/key-names"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import {
    attr_register_resource, md_boolean, md_number, md_string, md_temporal, metadataFieldId$, sys_accounting_record_type,
    sys_accounting_position, sys_accounting_boundary, sys_field_indexing, sys_register_document_position, type sys_register_boundary,
    type Md_accounting_register, type md_accounting_register, type md_document,
} from "src/platform/metadata/metadata"
import {recorderDocumentMembers$} from "src/platform/metadata/recorder-type"
import {normalizeRegisterBoundarySqlValues$, registerBoundarySqlParts$} from "src/platform/metadata/recorder-register"
import {fieldValueIsFilled$} from "src/platform/runtime/filled-value"
import {isEmptyRef$, isRef$, refGuid$, sameRef$, strictReferenceGuidForType$, type Ref} from "./impl-ref"
import {normalizeServerTemporalJson$} from "./server-temporal-wire"

type RecordFields$ = md_accounting_register & {
    period$: Date
    recorder$: Ref<md_document> | null
    active$: boolean
    rn$: number
    record_type$?: sys_accounting_record_type
}
type Recorder$<T extends Md_accounting_register> =
    InstanceType<T> extends {recorder$: infer R} ? R & (Ref<md_document> | null) : Ref<md_document> | null
type Row$<T extends Md_accounting_register> = InstanceType<T> & RecordFields$
type Column$<T extends Md_accounting_register> = Exclude<keyof InstanceType<T>, keyof md_accounting_register> & DollarKey
type Snapshot$<T extends Md_accounting_register> = Pick<InstanceType<T>, Column$<T>> & {point_in_time$: sys_register_document_position}
type RowJson$ = Record<string, unknown>
type Period$ = Date | sys_register_document_position | sys_register_boundary | sys_accounting_position | sys_accounting_boundary
type WireBoundary$ = {period: string, period_adjustment?: number, recorder: string | null, inclusive: boolean} | null
export type AccountingSelection$<T extends Md_accounting_register> = [
    start$?: Period$, end$?: Period$, filter$?: Partial<Pick<InstanceType<T>, Column$<T>>>, order$?: string,
]

/** A configuration supplies its own authorized server operation. No browser privilege to write arbitrary sets. */
export type AccountingRecordOperation$ = (request$: {
    type_id: string
    mode: "replace" | "append" | "read"
    recorder: string | null
    rows: RowJson$[]
    params: {lock_for_update: boolean}
    load_mode: boolean
} | {
    type_id: string
    mode: "select"
    start: WireBoundary$
    end: WireBoundary$
    filter: {id: string, value: unknown} | null
    order: string | null
    descending: boolean
}) => Promise<readonly unknown[]>

function checkRecorder$(type$: Md_accounting_register, ref$: Ref<md_document>) {
    const members$ = recorderDocumentMembers$(type$.fields_$.recorder$.value_type$)
    const document$ = members$.find(member$ => ref$ instanceof member$)
    if (!document$ || !isRef$(ref$)) throw new TypeError("Expected a recorder of this accounting register")
    return strictReferenceGuidForType$(document$, refGuid$(ref$))
}

export function accountingRecordKey$<T extends Md_accounting_register>(type$: T, recorder$: NonNullable<Recorder$<T>>, rn$: number) {
    checkRecorder$(type$, recorder$)
    if (!Number.isSafeInteger(rn$) || rn$ < 0) throw new RangeError("Invalid accounting record line number")
    return Object.freeze({recorder$, rn$})
}

/** Filter.Set changes Selected, without losing unsaved edits. A document still owns its original scope. */
export class sys_accounting_register_record_set<T extends Md_accounting_register> implements Iterable<Row$<T>> {
    private readonly targets_$ = new WeakMap<Row$<T>, Row$<T>>()
    private rows_$: Row$<T>[] = []
    private selected_state_$ = false
    private dirty_$ = false
    private pending_$ = false
    private filter_value_$: Recorder$<T> | undefined
    readonly filter$: {readonly recorder$: {
        readonly use$: boolean
        readonly value$: Recorder$<T> | undefined
        set_$(ref$?: Recorder$<T>): void
    }}
    write$ = false
    lock_for_update$ = false
    load_mode$ = false

    constructor(readonly type$: T, private readonly operation_$?: AccountingRecordOperation$,
                private readonly document_$?: Ref<md_document>) {
        const set$ = this
        this.filter$ = {recorder$: {
            get use$() { return set$.filter_value_$ !== undefined },
            get value$() { return set$.filter_value_$ },
            set_$(value$) {
                set$.assertIdle$()
                if (value$ === undefined) return
                if (value$ !== null) checkRecorder$(type$, value$)
                if (!sameRef$(set$.filter_value_$, value$)) set$.selected_state_$ = false
                set$.filter_value_$ = value$
            },
        }}
        if (document_$) this.filter$.recorder$.set_$(document_$ as Recorder$<T>)
    }

    [Symbol.iterator]() { return this.rows_$[Symbol.iterator]() }
    count_$() { return this.rows_$.length }
    selected_$() { return this.selected_state_$ }
    modified_$() { return this.dirty_$ }
    index_of_$(row$: Row$<T>) { return this.rows_$.indexOf(row$) }
    get_$(index$: number) { return this.rows_$[this.index$(index$)] }

    private assertIdle$() {
        if (this.pending_$) throw new Error("Accounting record operation is already in progress")
    }

    private index$(target$: number | Row$<T>, insert$ = false) {
        const i$ = typeof target$ === "number" ? target$ : this.index_of_$(target$)
        if (!Number.isInteger(i$) || i$ < 0 || i$ >= this.count_$() + Number(insert$)) {
            throw new RangeError("Invalid accounting record index")
        }
        return i$
    }

    private field$(key$: PropertyKey) {
        const field$ = typeof key$ === "string" && this.type$.fields_$[key$ as DollarKey]
        if (!field$ || key$ !== field$.name$) throw new TypeError(`Unknown accounting field ${String(key$)}`)
        return field$
    }

    private tracked$(target$: Row$<T>) {
        const row$: Row$<T> = new Proxy(target$, {
            set: (obj$, key$, value$) => {
                this.assertIdle$()
                this.field$(key$)
                if (key$ === keyNames$.rn$) throw new TypeError("Accounting record line number is read-only")
                const changed$ = Reflect.set(obj$, key$, value$)
                if (changed$ && this.targets_$.has(row$)) this.dirty_$ = true
                return changed$
            },
            deleteProperty() { throw new TypeError("Cannot delete an accounting field") },
        })
        this.targets_$.set(row$, target$)
        return row$
    }

    insert_$(index$: number, values$?: Partial<InstanceType<T>>) {
        this.assertIdle$()
        this.index$(index$, true)
        const row$ = this.tracked$(this.type$.adjust_value$({active$: true} as never) as Row$<T>)
        if (values$) Object.assign(row$, values$)
        this.rows_$.splice(index$, 0, row$)
        this.dirty_$ = true
        return row$
    }
    add_$(values$?: Partial<InstanceType<T>>) { return this.insert_$(this.count_$(), values$) }
    add_debit_$() {
        const row$ = this.add_$()
        if (!this.type$.correspondence$) row$.record_type$ = sys_accounting_record_type.debit$
        return row$
    }
    add_credit_$() {
        const row$ = this.add_$()
        if (!this.type$.correspondence$) row$.record_type$ = sys_accounting_record_type.credit$
        return row$
    }
    move_$(target$: number | Row$<T>, distance$: number) {
        this.assertIdle$()
        const from$ = this.index$(target$)
        const to$ = this.index$(from$ + distance$)
        const [row$] = this.rows_$.splice(from$, 1)
        this.rows_$.splice(to$, 0, row$)
        this.dirty_$ = true
    }
    delete_$(target$: number | Row$<T>) {
        this.assertIdle$()
        this.targets_$.delete(this.rows_$.splice(this.index$(target$), 1)[0])
        this.dirty_$ = true
    }
    clear_$() {
        this.assertIdle$()
        this.discard$()
        this.dirty_$ = true
    }
    set_active_$(active$: boolean) {
        this.assertIdle$()
        for (const row$ of this) row$.active$ = active$
    }
    check_filling_$() {
        const required$ = valuesIncludingInherited(this.type$.fields_$).filter(field$ => field$.required$)
        return this.rows_$.every(row$ => required$.every(field$ =>
            fieldValueIsFilled$(Reflect.get(row$, field$.name$), field$.value_type$)))
    }

    private discard$() {
        for (const row$ of this) this.targets_$.delete(row$)
        this.rows_$ = []
    }

    total_$(key$: Column$<T>) {
        const type$ = this.field$(key$).value_type$
        if (!type$ || !(type$.prototype instanceof md_number || type$ === md_number)) return 0
        const precision$ = (type$ as typeof md_number).precision$
        const scale$ = 10 ** precision$
        let units$ = 0n
        for (const row$ of this) {
            const value$ = Reflect.get(row$, key$)
            if (typeof value$ === "number") units$ += BigInt(value$.toFixed(precision$).replace(".", ""))
        }
        return Number(units$) / scale$
    }

    unload_column_$<K extends Column$<T>>(key$: K): InstanceType<T>[K][] {
        this.field$(key$)
        return this.rows_$.map(row$ => row$.copy_object_$()[key$])
    }
    load_column_$<K extends Column$<T>>(values$: readonly InstanceType<T>[K][], key$: K) {
        this.assertIdle$()
        this.field$(key$)
        for (let i$ = 0; i$ < Math.min(this.count_$(), values$.length); i$++) {
            // Unlike direct assignment, LoadColumn may restore the line numbers of a previous snapshot.
            Reflect.set(this.targets_$.get(this.rows_$[i$])!, key$, values$[i$])
            this.dirty_$ = true
        }
    }

    unload_columns_$(columns$?: readonly (keyof Snapshot$<T>)[]) {
        return this.unload_$([], columns$)
    }
    unload_$(rows$: readonly Row$<T>[] = this.rows_$, columns$?: readonly (keyof Snapshot$<T>)[]) {
        if (!Array.isArray(rows$)) throw new TypeError("Expected an array of accounting records")
        const names$ = columns$ ?? [
            ...valuesIncludingInherited(this.type$.fields_$).map(f$ => f$.name$ as Column$<T>), keyNames$.point_in_time$ as "point_in_time$",
        ]
        for (const key$ of names$) if (key$ !== keyNames$.point_in_time$) this.field$(key$)
        const data$ = rows$.map(row$ => {
            if (!this.targets_$.has(row$)) throw new Error("Record does not belong to this set")
            const copy$ = row$.copy_object_$()
            return Object.fromEntries(names$.map(key$ => [
                key$, key$ === keyNames$.point_in_time$
                    ? sys_register_document_position.adjust_value$({period$: copy$.period$, recorder$: copy$.recorder$} as never)
                    : Reflect.get(copy$, key$),
            ])) as Partial<Snapshot$<T>>
        })
        return {columns$: [...names$], rows$: data$}
    }

    load_$(table$: {rows$: readonly Partial<Snapshot$<T>>[]}) {
        this.assertIdle$()
        const rows$ = table$.rows$.map(source$ => {
            const row$ = this.tracked$(this.type$.adjust_value$({active$: true} as never) as Row$<T>)
            for (const [name$, value$] of Object.entries(source$)) {
                if (name$ !== keyNames$.rn$ && name$ !== keyNames$.point_in_time$) Reflect.set(row$, name$, value$)
            }
            return row$
        })
        this.discard$()
        this.rows_$ = rows$
        this.dirty_$ = true
    }

    private typeId$() { return "1" + (this.type$.code$ & 65535).toString(16).padStart(4, "0") }
    private encode$(row$: Row$<T>): RowJson$ {
        return Object.fromEntries(valuesIncludingInherited(this.type$.fields_$).map(field$ => [
            String(metadataFieldId$(field$)), field$.valueToJSON$(Reflect.get(row$, field$.name$), "0") ?? null,
        ]))
    }

    private decode$(data$: readonly unknown[], recorder$?: Ref<md_document> | null) {
        const fields$ = valuesIncludingInherited(this.type$.fields_$)
        const ids$ = new Set(fields$.map(field$ => String(metadataFieldId$(field$))))
        return data$.map(value$ => {
            if (!value$ || typeof value$ !== "object" || Array.isArray(value$) ||
                Object.keys(value$).length !== ids$.size || Object.keys(value$).some(id$ => !ids$.has(id$))) {
                throw new Error("Unknown or missing accounting field in server response")
            }
            const json$ = normalizeServerTemporalJson$(this.type$, value$, "Accounting record")
            const row$ = this.type$.adjust_value$(json$ as never) as Row$<T>
            if (recorder$ !== undefined && !sameRef$(recorder$, row$.recorder$)) {
                throw new Error("Unexpected recorder in accounting response")
            }
            return row$
        })
    }

    private async request$(mode$: "read" | "replace" | "append") {
        this.assertIdle$()
        const recorder$ = this.document_$ ?? this.filter_value_$
        const empty$ = isEmptyRef$(recorder$)
        if (empty$ && mode$ !== "read") throw new Error("Nonempty accounting recorder filter required for writing")
        if (!this.operation_$ && !empty$) throw new Error("Missing accounting record server operation")
        this.pending_$ = true
        try {
            const result$ = !this.operation_$ ? [] : await this.operation_$({
                type_id: this.typeId$(), mode: mode$, recorder: refGuid$(recorder$) ?? null,
                rows: mode$ === "read" ? [] : this.rows_$.map(row$ => this.encode$(row$)),
                params: {lock_for_update: this.lock_for_update$}, load_mode: this.load_mode$,
            })
            const rows$ = this.decode$(result$, recorder$)
            if (mode$ === "replace") {
                // A write retains row identity. A read creates a new selection.
                const fields$ = valuesIncludingInherited(this.type$.fields_$)
                for (const [index$, row$] of rows$.entries()) {
                    const target$ = this.targets_$.get(this.rows_$[index$])
                    if (target$) {
                        for (const field$ of fields$) Reflect.set(target$, field$.name$, Reflect.get(row$, field$.name$))
                    } else this.rows_$.push(this.tracked$(row$))
                }
                for (const removed$ of this.rows_$.splice(rows$.length)) this.targets_$.delete(removed$)
            } else {
                this.discard$()
                if (mode$ === "read") this.rows_$ = rows$.map(row$ => this.tracked$(row$))
            }
            this.dirty_$ = false
            this.selected_state_$ = mode$ !== "append"
            return this
        } finally {
            this.pending_$ = false
        }
    }

    read_$() { return this.request$("read") }
    write_$(replace$ = true) { return this.request$(replace$ ? "replace" : "append") }

    async select_$(...args$: AccountingSelection$<T>) {
        if (!this.operation_$) throw new Error("Missing accounting record server operation")
        const [start$, end$, filter$, order$ = ""] = args$
        const boundary$ = (b$?: Period$): WireBoundary$ => {
            if (b$ === undefined) return null
            if (b$ instanceof sys_accounting_position || b$ instanceof sys_accounting_boundary) {
                const length$ = this.type$.period_adjustment_length$
                const adjustment$ = b$.period_adjustment$
                if (!Number.isInteger(adjustment$) || adjustment$ < 0 || adjustment$ >= 10 ** length$ ||
                    (!length$ && b$ instanceof sys_accounting_position))
                    throw new RangeError("Invalid accounting period adjustment")
                if (b$ instanceof sys_accounting_position && b$.recorder$ == null)
                    throw new TypeError("Accounting position requires a recorder reference")
                const part$ = registerBoundarySqlParts$(b$.period$, b$.recorder$,
                    b$ instanceof sys_accounting_boundary ? b$.inclusive$ : true, this.type$)
                return {period: part$.period$, period_adjustment: adjustment$, recorder: part$.recorder$, inclusive: part$.inclusive$}
            }
            const part$ = normalizeRegisterBoundarySqlValues$(b$, this.type$, "turnovers")
            return {period: part$.period$, recorder: part$.recorder$, inclusive: part$.inclusive$}
        }
        let condition$ = null
        if (filter$ !== undefined) {
            const keys$ = Object.keys(filter$)
            if (keys$.length !== 1) throw new TypeError("Expected one accounting filter field")
            const f$ = this.field$(keys$[0])
            if (f$.indexing$ !== sys_field_indexing.yes$ && f$.indexing$ !== sys_field_indexing.with_additional_ordering$ ||
                f$ instanceof attr_register_resource) {
                throw new TypeError("Expected an indexed accounting filter field")
            }
            const value$ = f$.valueToJSON$(Reflect.get(filter$, keys$[0]), "0")
            condition$ = {id: String(metadataFieldId$(f$)), value: value$ ?? null}
        }
        const [head$, direction$, extra$] = order$.trim().split(/\s+/)
        if (extra$ || direction$ && (!/^(asc|desc)$/i.test(direction$) || /^(asc|desc)$/i.test(head$)))
            throw new TypeError("Expected an accounting field and optional ASC or DESC direction")
        let orderId$ = null
        if (head$ && !/^(asc|desc)$/i.test(head$)) {
            const f$ = this.field$(head$)
            const t$ = f$.value_type$
            if (f$ instanceof attr_register_resource) throw new TypeError("Cannot order accounting records by a resource")
            if (!(f$.indexing$ === sys_field_indexing.yes$ || f$.indexing$ === sys_field_indexing.with_additional_ordering$)
                || !t$ || ![md_boolean, md_number, md_string, md_temporal].some(base$ => t$ === base$ || t$.prototype instanceof base$)) {
                throw new TypeError("Expected an indexed base field for accounting order")
            }
            orderId$ = String(metadataFieldId$(f$))
        }
        return this.decode$(await this.operation_$({
            type_id: this.typeId$(), mode: "select", start: boundary$(start$), end: boundary$(end$),
            filter: condition$, order: orderId$, descending: (direction$ ?? head$).toLowerCase() === "desc",
        }))
    }
}
