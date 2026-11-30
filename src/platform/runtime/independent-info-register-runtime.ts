import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {fetchPost} from "src/platform/core/helpers";
import {attr_memory, metadataFieldId$, type md_independent_info_register, type sys_register_boundary} from "src/platform/metadata/metadata";
import {normalizeRegisterBoundarySqlValues$} from "src/platform/metadata/recorder-register"
import {operationResponseError$} from "src/platform/runtime/operation-messages";
import {normalizeServerTemporalJson$} from "src/platform/runtime/server-temporal-wire"

export type IndependentRegisterFilter$<Row$> = Partial<{
    [Key$ in keyof Row$ as Key$ extends `${string}$`
        ? Key$ extends keyof md_independent_info_register ? never
            : Row$[Key$] extends (...args$: any[]) => any ? never : Key$
        : never]: Row$[Key$]
}>

export type IndependentRegisterSnapshot$<Row$> = {
    readonly row$: Row$
    /** Opaque canonical full-row state returned by the server and used only for CAS. */
    readonly expected$: string
    /** Complete primary key, including the normalized period when present. */
    readonly key$: Record<string, unknown>
}

export type sys_information_register_record<Register$ extends typeof md_independent_info_register> =
    InstanceType<Register$>

export class sys_information_register_record_set<Register$ extends typeof md_independent_info_register> implements Iterable<InstanceType<Register$>> {
    readonly type$: Register$
    filter$: IndependentRegisterFilter$<InstanceType<Register$>>
    private records_$: InstanceType<Register$>[] = []
    private baseline_$ = "[]"
    private expected_$?: string
    private readFilter_$?: string
    private selected_state_$ = false

    constructor(type$: Register$, filter$: IndependentRegisterFilter$<InstanceType<Register$>> = {}) {
        this.type$ = type$
        this.filter$ = filter$
    }

    [Symbol.iterator]() { return this.records_$[Symbol.iterator]() }
    add_$(value$?: Partial<InstanceType<Register$>>) {
        const row$ = this.type$.adjust_value$(value$ as never) as InstanceType<Register$>
        this.records_$.push(row$)
        return row$
    }
    insert_$(index$: number, value$?: Partial<InstanceType<Register$>>) {
        if (!Number.isInteger(index$) || index$ < 0 || index$ > this.records_$.length) throw new RangeError("Invalid register record index")
        const row$ = this.type$.adjust_value$(value$ as never) as InstanceType<Register$>
        this.records_$.splice(index$, 0, row$)
        return row$
    }
    delete_$(index$: number) {
        if (!Number.isInteger(index$) || index$ < 0 || index$ >= this.records_$.length) throw new RangeError("Invalid register record index")
        this.records_$.splice(index$, 1)
    }
    clear_$() { this.records_$ = [] }
    count_$() { return this.records_$.length }
    get_$(index$: number) { return this.records_$[index$] }
    index_of_$(row$: InstanceType<Register$>) { return this.records_$.indexOf(row$) }
    selected_$() { return this.selected_state_$ }
    modified_$() { return canonicalJson$(this.records_$.map(row$ => registerRowJson$(this.type$, row$))) !== this.baseline_$ }
    private async requestSet$(write$?: boolean) {
        const filter$ = encodeRegisterFilter$(this.type$, this.filter$, "read")
        if (write$ !== undefined && this.readFilter_$ !== undefined && this.readFilter_$ !== canonicalJson$(filter$))
            throw new Error("Read the record set after changing its filter")
        const reply$ = await fetchPost<{data: {rows: unknown[], expected: string}}>("runtime/info_register", {
            type_id: "1" + (this.type$.code$ & 65535).toString(16).padStart(4,"0"),
            operation: write$ === undefined ? "read_set" : "write_set", filter: filter$,
            ...(write$ === undefined ? {} : {rows:this.records_$.map(row$ => registerRowJson$(this.type$,row$)),
                replace:write$, expected:this.expected_$ ?? null}),
        }, configurationRequestContext$(this.type$))
        if (reply$.ok !== 1) throw operationResponseError$(reply$, "Register record set operation failed")
        if (!Array.isArray(reply$.data?.rows) || typeof reply$.data.expected !== "string")
            throw new Error("Invalid record set response")
        this.records_$ = reply$.data.rows.map(row$ => decodeRegisterRow$(this.type$,row$))
        this.expected_$ = reply$.data.expected
        this.readFilter_$ = canonicalJson$(filter$)
        this.baseline_$ = canonicalJson$(this.records_$.map(row$ => registerRowJson$(this.type$,row$)))
        this.selected_state_$ = true
        return this
    }
    read_$() { return this.requestSet$() }
    write_$(replace$ = true) { return this.requestSet$(replace$) }
}

export class sys_information_register_record_manager<Register$ extends typeof md_independent_info_register> {
    readonly type$: Register$
    readonly record_$: InstanceType<Register$>
    private original_snapshot_$?: IndependentRegisterSnapshot$<InstanceType<Register$>>
    private readonly initial_key_$?: Record<string, unknown>
    private baseline_$?: string
    private baseline_values_$?: readonly unknown[]
    private selected_state_$ = false

    constructor(type$: Register$, value$?: Partial<InstanceType<Register$>>, exactKey$?: Record<string, unknown>) {
        this.type$ = type$
        this.record_$ = type$.adjust_value$(value$ as never) as InstanceType<Register$>
        this.initial_key_$ = exactKey$
        // A new draft may contain not-yet-selected reference/union placeholders which
        // are valid form state but are intentionally rejected by the wire codec.
        this.baseline_values_$ = registerRowState$(type$, this.record_$)
    }

    selected_$() { return this.selected_state_$ }
    modified_$() {
        return this.baseline_$ === undefined
            ? !registerRowStateEquals$(registerRowState$(this.type$, this.record_$), this.baseline_values_$ ?? [])
            : canonicalJson$(registerRowJson$(this.type$, this.record_$)) !== this.baseline_$
    }
    fill_$(value$: Partial<InstanceType<Register$>>) {
        applyRegisterRow$(this.type$, this.record_$, this.type$.adjust_value$(value$ as never) as InstanceType<Register$>)
        return this
    }
    async read_$() {
        const snapshot$ = await independentRegisterLoad$(this.type$, this.original_snapshot_$?.key$ ??
            this.initial_key_$ ?? registerKeyJson$(this.type$, this.record_$))
        applyRegisterRow$(this.type$, this.record_$, snapshot$.row$)
        this.original_snapshot_$ = snapshot$
        this.baseline_$ = canonicalJson$(registerRowJson$(this.type$, snapshot$.row$))
        this.baseline_values_$ = undefined
        this.selected_state_$ = true
        return this
    }
    async write_$(replace$ = !!this.original_snapshot_$) {
        let prior$ = this.original_snapshot_$
        if (replace$ && !prior$) {
            const key$ = registerKeyJson$(this.type$,this.record_$)
            const filter$ = Object.fromEntries(independentRegisterKeyFields$(this.type$).map(field$ =>
                [field$.name$,(this.record_$ as Record<string, unknown>)[field$.name$]])) as IndependentRegisterFilter$<InstanceType<Register$>>
            if ((await independentRegisterRequest$(this.type$,filter$)).length)
                prior$ = await independentRegisterLoad$(this.type$,key$)
        }
        const snapshot$ = replace$ && prior$
            ? await independentRegisterUpdate$(this.type$, prior$, this.record_$)
            : await independentRegisterCreate$(this.type$, this.record_$)
        applyRegisterRow$(this.type$, this.record_$, snapshot$.row$)
        this.original_snapshot_$ = snapshot$
        this.baseline_$ = canonicalJson$(registerRowJson$(this.type$, snapshot$.row$))
        this.baseline_values_$ = undefined
        this.selected_state_$ = true
        return this
    }
    async delete_$() {
        if (!this.original_snapshot_$) await this.read_$()
        await independentRegisterDelete$(this.type$, this.original_snapshot_$ as IndependentRegisterSnapshot$<InstanceType<Register$>>)
        this.original_snapshot_$ = undefined
        this.baseline_$ = undefined
        this.baseline_values_$ = registerRowState$(this.type$, this.record_$)
        this.selected_state_$ = false
    }
}

export type InformationRegisterRecordManager$<Register$ extends typeof md_independent_info_register> =
    sys_information_register_record_manager<Register$> & InstanceType<Register$>

export function createIndependentRegisterRecordManager$<Register$ extends typeof md_independent_info_register>(
    type$: Register$,
    value$?: Partial<InstanceType<Register$>>,
    exactKey$?: Record<string, unknown>,
): InformationRegisterRecordManager$<Register$> {
    const manager$ = new sys_information_register_record_manager(type$, value$, exactKey$)
    return new Proxy(manager$, {
        get(target$, property$, receiver$) {
            if (Reflect.has(target$, property$)) return Reflect.get(target$, property$, receiver$)
            return Reflect.get(target$.record_$ as object, property$, target$.record_$)
        },
        set(target$, property$, value$, receiver$) {
            if (typeof property$ === "string" && property$ in type$.fields_$) {
                return Reflect.set(target$.record_$ as object, property$, value$, target$.record_$)
            }
            return Reflect.set(target$, property$, value$, receiver$)
        },
        has(target$, property$) {
            return Reflect.has(target$, property$) || Reflect.has(target$.record_$ as object, property$)
        },
    }) as InformationRegisterRecordManager$<Register$>
}

type RegisterOperation$ = "load" | "create" | "update" | "delete"

function canonicalJson$(value$: unknown): string {
    if (Array.isArray(value$)) return `[${value$.map(canonicalJson$).join(",")}]`
    if (value$ && typeof value$ === "object") {
        const entries$ = Object.entries(value$ as Record<string, unknown>).sort(([left$], [right$]) => left$.localeCompare(right$))
        return `{${entries$.map(([key$, entry$]) => `${JSON.stringify(key$)}:${canonicalJson$(entry$)}`).join(",")}}`
    }
    return JSON.stringify(value$) ?? "null"
}

function registerFields$<Class$ extends typeof md_independent_info_register>(type$: Class$) {
    return Object.values(type$.fields_$)
}

/** Dynamic View row keys follow the published primary key, independently of field display order. */
export function independentRegisterKeyFields$(type$: typeof md_independent_info_register) {
    const dimensions$ = registerFields$(type$).filter(field$ => field$ !== type$.fields_$.period$ && field$.info_register_kind$?.id$ === 1)
    const period$ = type$.fields_$.period$
    if (!period$) return dimensions$
    // The publisher orders dimensions by their textual field IDs when it builds the heap.
    dimensions$.sort((left$, right$) => String(left$.code$).localeCompare(String(right$.code$), "en"))
    return [period$, ...dimensions$]
}

function registerRowState$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    row$: InstanceType<Class$>,
) {
    const record$ = row$ as unknown as Record<string, unknown>
    return registerFields$(type$).map(field$ => {
        const value$ = record$[field$.name$]
        // Snapshot nested values, so editing a child cannot change the baseline.
        if (field$ instanceof attr_memory) return canonicalJson$(field$.valueToJSON$(value$, "0") ?? null)
        return value$ instanceof Date ? new Date(value$.getTime()) : value$
    })
}

function registerRowStateEquals$(left$: readonly unknown[], right$: readonly unknown[]) {
    return left$.length === right$.length && left$.every((value$, index$) => {
        const other$ = right$[index$]
        return value$ instanceof Date && other$ instanceof Date
            ? value$.getTime() === other$.getTime()
            : Object.is(value$, other$)
    })
}

function registerKeyJson$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    row$: InstanceType<Class$>,
) {
    const json$: Record<string, unknown> = {}
    for (const field$ of independentRegisterKeyFields$(type$)) {
        const value$ = (row$ as unknown as Record<string, unknown>)[field$.name$]
        json$[String(metadataFieldId$(field$))] = field$.valueToJSON$(value$, "0") ?? null
    }
    return json$
}

function registerRowJson$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    row$: InstanceType<Class$>,
) {
    const json$: Record<string, unknown> = {}
    for (const field$ of registerFields$(type$)) {
        const value$ = (row$ as unknown as Record<string, unknown>)[field$.name$]
        json$[String(metadataFieldId$(field$))] = field$.valueToJSON$(value$, "0") ?? null
    }
    return json$
}

function registerChangedFieldsJson$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    original$: InstanceType<Class$>,
    candidate$: InstanceType<Class$>,
) {
    const before$ = registerRowJson$(type$, original$)
    const after$ = registerRowJson$(type$, candidate$)
    return Object.fromEntries(Object.entries(after$).filter(([id$, value$]) =>
        canonicalJson$(value$) !== canonicalJson$(before$[id$])))
}

function applyRegisterRow$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    target$: InstanceType<Class$>,
    source$: InstanceType<Class$>,
) {
    const targetRecord$ = target$ as unknown as Record<string, unknown>
    // Keep the editor's nested values separate from its original CAS snapshot.
    const sourceRecord$ = source$.copy_object_$() as unknown as Record<string, unknown>
    for (const field$ of registerFields$(type$)) targetRecord$[field$.name$] = sourceRecord$[field$.name$]
}

function decodeRegisterRow$<Class$ extends typeof md_independent_info_register>(type$: Class$, value$: unknown) {
    const fields$ = registerFields$(type$)
    const ids$ = new Set(fields$.map(field$ => String(metadataFieldId$(field$))))
    if (!value$ || typeof value$ !== "object" || Array.isArray(value$) ||
        Object.keys(value$).length !== ids$.size || Object.keys(value$).some(id$ => !ids$.has(id$))) {
        throw new Error("Register response contains unknown or missing field identities")
    }
    return type$.adjust_value$(normalizeServerTemporalJson$(type$, value$, "Register response") as never) as InstanceType<Class$>
}

async function registerEditorRequest$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    operation$: RegisterOperation$,
    key$: Record<string, unknown>,
    expected$: string | null,
    candidate$: Record<string, unknown> | null,
) {
    const response$ = await fetchPost<Record<string, unknown>>("runtime/info_register", {
        type_id: '1' + (type$.code$ & 0xffff).toString(16).padStart(4, "0"),
        operation: operation$,
        key: key$,
        expected: expected$,
        candidate: candidate$,
    }, configurationRequestContext$(type$))
    if (response$.ok !== 1) throw operationResponseError$(response$, "Information register operation failed")
    const data$ = response$.data
    if (!data$ || typeof data$ !== "object" || Array.isArray(data$) ||
        Object.keys(data$).length !== 3 || !Object.hasOwn(data$, "rows") || !Object.hasOwn(data$, "expected") ||
        !Object.hasOwn(data$, "key")) {
        throw new Error("Register editor response must contain rows, expected state, and key")
    }
    const {rows: rows$, expected: returnedExpected$, key: returnedKey$} = data$ as Record<string, unknown>
    if (!Array.isArray(rows$) || (operation$ === "delete"
        ? rows$.length !== 0 || returnedExpected$ !== null || returnedKey$ !== null
        : rows$.length !== 1 || typeof returnedExpected$ !== "string" ||
            !returnedKey$ || typeof returnedKey$ !== "object" || Array.isArray(returnedKey$))) {
        throw new Error("Register editor response contains an invalid state token")
    }
    if (operation$ !== "delete") {
        const dimensions$ = independentRegisterKeyFields$(type$)
        const key$ = returnedKey$ as Record<string, unknown>
        if (Object.keys(key$).length !== dimensions$.length ||
            dimensions$.some(field$ => !Object.hasOwn(key$, String(metadataFieldId$(field$))))) {
            throw new Error("Register editor response contains an incomplete dimension key")
        }
    }
    return {rows$, expected$: returnedExpected$ as string | null, key$: returnedKey$ as Record<string, unknown> | null}
}

export function independentRegisterKeyFromDynamicView$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    key$: readonly unknown[],
) {
    const dimensions$ = independentRegisterKeyFields$(type$)
    if (key$.length !== dimensions$.length) throw new Error("Dynamic View register key has the wrong dimension count")
    // Dynamic View key components are already wire-encoded. Materializing them here
    // would round exact numeric identity before the first editor request.
    const encoded$ = Object.fromEntries(dimensions$.map((field$, index$) => [String(metadataFieldId$(field$)), key$[index$]]))
    return encoded$
}

export async function independentRegisterLoad$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    key$: Record<string, unknown>,
): Promise<IndependentRegisterSnapshot$<InstanceType<Class$>>> {
    const data$ = await registerEditorRequest$(type$, "load", key$, null, null)
    return {row$: decodeRegisterRow$(type$, data$.rows$[0]), expected$: data$.expected$ as string,
        key$: data$.key$ as Record<string, unknown>}
}

export async function independentRegisterCreate$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    candidate$: InstanceType<Class$>,
): Promise<IndependentRegisterSnapshot$<InstanceType<Class$>>> {
    const data$ = await registerEditorRequest$(type$, "create", registerKeyJson$(type$, candidate$), null,
        registerRowJson$(type$, candidate$))
    return {row$: decodeRegisterRow$(type$, data$.rows$[0]), expected$: data$.expected$ as string,
        key$: data$.key$ as Record<string, unknown>}
}

export async function independentRegisterUpdate$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    original$: IndependentRegisterSnapshot$<InstanceType<Class$>>,
    candidate$: InstanceType<Class$>,
): Promise<IndependentRegisterSnapshot$<InstanceType<Class$>>> {
    const data$ = await registerEditorRequest$(type$, "update", original$.key$, original$.expected$,
        registerChangedFieldsJson$(type$, original$.row$, candidate$))
    return {row$: decodeRegisterRow$(type$, data$.rows$[0]), expected$: data$.expected$ as string,
        key$: data$.key$ as Record<string, unknown>}
}

export async function independentRegisterDelete$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    original$: IndependentRegisterSnapshot$<InstanceType<Class$>>,
): Promise<void> {
    const data$ = await registerEditorRequest$(type$, "delete", original$.key$, original$.expected$, null)
    if (data$.rows$.length) throw new Error("Register delete returned an unexpected stored record")
}

/** Only the envelope is structural; row values always use their materialized descriptors. */
export async function independentRegisterRequest$<Class$ extends typeof md_independent_info_register>(
    type$: Class$,
    filter$: IndependentRegisterFilter$<InstanceType<Class$>>,
    operation$: "read" | "slice_last" | "slice_first" = "read",
    at$?: Date | sys_register_boundary,
    inclusive$?: boolean,
): Promise<InstanceType<Class$>[]> {
    const boundary$ = at$ === undefined ? undefined : normalizeRegisterBoundarySqlValues$(at$, type$, "slice")
    const filterJson$ = encodeRegisterFilter$(type$,filter$,operation$)
    const response$ = await fetchPost<Record<string, unknown>>("runtime/info_register", {
        type_id: '1' + (type$.code$ & 0xffff).toString(16).padStart(4, "0"),
        operation: operation$,
        ...(operation$ === "read" ? {rows: []} : {at: boundary$?.period$ ?? null, inclusive: inclusive$ ?? boundary$?.inclusive$ ?? true}),
        filter: filterJson$,
    }, configurationRequestContext$(type$))
    if (response$.ok !== 1) throw operationResponseError$(response$, "Information register operation failed")
    if (!Array.isArray(response$.data)) throw new Error("Register response must contain records")
    return response$.data.map((row$: unknown) => decodeRegisterRow$(type$, row$))
}

function encodeRegisterFilter$<Class$ extends typeof md_independent_info_register>(type$: Class$,
    filter$: IndependentRegisterFilter$<InstanceType<Class$>>, operation$: "read" | "slice_first" | "slice_last") {
    const fields$ = registerFields$(type$)
    const keys$ = independentRegisterKeyFields$(type$)
    if (!keys$.length) throw new Error("Register has no key")
    if (operation$ !== "read" && !type$.fields_$.period$) throw new Error("Register slices require calendar periodicity")
    const filterJson$: Record<string, unknown> = {}
    const filterRow$ = type$.adjust_value$()
    for (const name$ of Object.keys(filter$)) {
        const field$ = fields$.find(field$ => field$.name$ === name$)
        if (!field$ || operation$ === "read" && !keys$.includes(field$)) throw new Error("Register filter accepts only key fields")
        ;(filterRow$ as unknown as Record<string, unknown>)[name$] = (filter$ as Record<string, unknown>)[name$]
        filterJson$[String(metadataFieldId$(field$))] = field$.valueToJSON$((filterRow$ as unknown as Record<string, unknown>)[name$], "0") ?? null
    }
    return filterJson$
}

export async function independentRegisterExtreme$<Class$ extends typeof md_independent_info_register>(
    type$: Class$, direction$: "slice_first" | "slice_last", at$: Date | sys_register_boundary | undefined,
    dimensions$: IndependentRegisterFilter$<InstanceType<Class$>>) {
    const keys$ = independentRegisterKeyFields$(type$).filter(field$ => field$ !== type$.fields_$.period$)
    if (Object.keys(dimensions$).length !== keys$.length || keys$.some(field$ => !Object.hasOwn(dimensions$,field$.name$)))
        throw new Error("A single register record requires all dimensions")
    const rows$ = await independentRegisterRequest$(type$,dimensions$,direction$,at$)
    if (rows$.length > 1) throw new Error("Multiple register records matched one dimension key")
    return rows$[0] as InstanceType<Class$> | undefined
}
