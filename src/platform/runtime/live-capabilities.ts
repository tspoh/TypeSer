import type {md_persistent} from "src/platform/metadata/metadata"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {sys_ui_form_command} from "src/platform/ui/model/ui-items"

export const enum TypeCapability {view = 1, create = 2, edit = 4, mark = 8, delete = 16, post = 32, unpost = 64}
export const enum SystemCapability {allFunctions = 1, deleteMarked = 2, findReferences = 4, recalculateTotals = 8}

export type CapabilityRequirement$ = {type$?: number, mask$?: number, command$?: number, system$?: SystemCapability, object$?: md_persistent}
export type ObjectCapabilities$ = {mask: number, reason?: string, epoch?: string}
export type CapabilitySnapshot$ = {epoch: string, types: Record<string,number>, commands: Record<string,number>, system: number, object_types?: number[]}

function validMask$(value$: unknown, max$: number): value$ is number {
    return typeof value$ === "number" && Number.isInteger(value$) && value$ >= 0 && value$ <= max$
}

export function objectCapabilities$(data$: unknown): ObjectCapabilities$ | undefined {
    if (data$ === undefined) return
    const value$ = data$ as ObjectCapabilities$
    if (!value$ || !validMask$(value$.mask,127) || typeof value$.epoch !== "string" || (value$.reason !== undefined && typeof value$.reason !== "string"))
        throw new Error("Invalid object capability response")
    return {mask: value$.mask, reason: value$.reason, epoch: value$.epoch}
}

function validMap$(map$: unknown, max$: number) {
    return map$ && typeof map$ === "object" && !Array.isArray(map$) &&
        Object.entries(map$).every(([code$, value$]) => /^-?\d+$/.test(code$) && validMask$(value$,max$))
}

function snapshot$(wire$: unknown): CapabilitySnapshot$ | undefined {
    const value$ = wire$ as CapabilitySnapshot$ & {system_ext?: number}
    if (!value$ || typeof value$.epoch !== "string" || !value$.epoch || !validMap$(value$.types,127) ||
        (value$.object_types !== undefined && (!Array.isArray(value$.object_types) || !value$.object_types.every(code$ => validMask$(code$,65535)))) ||
        !validMap$(value$.commands,1) || !validMask$(value$.system,15)) return
    const extra$ = value$.system_ext
    if (extra$ === undefined) return value$
    if (!validMask$(extra$, 0x7fffffff) || (extra$ & 7) !== 0) return
    return {...value$, system: value$.system | (extra$ & SystemCapability.recalculateTotals)}
}

/** One store per application manager. Responses belong to the identity that started the request. */
export class LiveCapabilities$ {
    private snapshot$?: CapabilitySnapshot$
    private readonly listeners$ = new Set<() => void>()
    private readonly failedListeners$ = new Set<() => void>()
    private identity$: string
    private pending$?: Promise<void>
    private generation$ = 0
    private disposed$ = false
    constructor(initial$: unknown, private readonly identityNow$: () => string,
        private readonly request$: (epoch$?: string) => Promise<unknown>) {
        this.snapshot$ = snapshot$(initial$)
        this.identity$ = identityNow$()
    }
    checksObjects$(type$: number) { return this.snapshot$?.object_types?.includes(type$ & 65535) ?? true }
    readonly epoch$ = () => this.snapshot$?.epoch ?? ""
    readonly subscribe$ = (listener$: () => void) => {
        this.listeners$.add(listener$)
        return () => {this.listeners$.delete(listener$); this.failedListeners$.delete(listener$)}
    }
    private notify$(listeners$: Set<() => void>) {
        // An unchanged epoch retries only the consumers that did not apply this snapshot.
        for (const listener$ of [...listeners$]) {
            if (!this.listeners$.has(listener$)) continue
            try {
                listener$()
                this.failedListeners$.delete(listener$)
            } catch (error$) {
                if (this.listeners$.has(listener$)) this.failedListeners$.add(listener$)
                console.error("Could not apply updated permissions", error$)
            }
        }
    }
    private set$(next$?: CapabilitySnapshot$) {
        if (this.snapshot$?.epoch === next$?.epoch) return this.notify$(this.failedListeners$)
        this.snapshot$ = next$
        this.notify$(this.listeners$)
    }
    allows$(required$: CapabilityRequirement$) {
        const map$ = this.snapshot$
        if (!map$ || this.disposed$ || this.identityNow$() !== this.identity$) return false
        const mask$ = required$.mask$ ?? TypeCapability.view
        return (required$.type$ === undefined || ((map$.types[required$.type$ & 65535] ?? 0) & mask$) === mask$) &&
            (required$.command$ === undefined || map$.commands[required$.command$] === 1) &&
            (required$.system$ === undefined || (map$.system & required$.system$) === required$.system$)
    }
    readonly refresh$ = (): Promise<void> => {
        if (this.disposed$) return Promise.resolve()
        const identity$ = this.identityNow$()
        if (this.identity$ !== identity$) {
            this.identity$ = identity$
            this.generation$++
            this.pending$ = undefined
            this.set$()
        }
        if (this.pending$) return this.pending$
        const version$ = this.generation$
        const current$ = () => !this.disposed$ && version$ === this.generation$ && identity$ === this.identityNow$()
        const pending$ = this.request$(this.snapshot$?.epoch).then(response$ => {
            if (!current$()) return
            const failure$ = response$ as {ok?: number, status?: number, er?: string} | undefined
            if (failure$?.ok === 0 && (failure$.status !== undefined ? failure$.status >= 500 : failure$.er === "Network error")) return
            const data$ = response$ as Partial<CapabilitySnapshot$> | undefined
            if (data$?.epoch && data$.epoch === this.snapshot$?.epoch) return this.notify$(this.failedListeners$)
            this.set$(snapshot$(response$))
        }, () => { /* Keep the last snapshot for the same admitted identity on transport failure. */ }).finally(() => {
            if (this.pending$ === pending$) this.pending$ = undefined
        })
        this.pending$ = pending$
        return pending$
    }
    dispose$() {
        this.disposed$ = true
        this.listeners$.clear()
        this.failedListeners$.clear()
        this.snapshot$ = undefined
    }
}

export function capabilitiesFor$(form$: RuntimeForm<any>) {
    return form$.layout_states_$?.manager$?.capabilities$
}

export function typeAllows$(form$: RuntimeForm<any>, required$: CapabilityRequirement$) {
    // Standalone configurator forms do not have an application session.
    return capabilitiesFor$(form$)?.allows$(required$) ?? true
}

export function allowsAction$(form$: RuntimeForm<any>, required$: CapabilityRequirement$) {
    const mask$ = required$.mask$ ?? 0
    const row$ = required$.object$?.object_capabilities_$
    return typeAllows$(form$,required$) && (!row$?.epoch || row$.epoch === capabilitiesFor$(form$)?.epoch$()) &&
        ((row$?.mask ?? 127) & mask$) === mask$
}

export function requireAction$(form$: RuntimeForm<any>, required$: CapabilityRequirement$) {
    if (allowsAction$(form$, required$)) return
    if (!typeAllows$(form$, required$)) throw new Error("You do not have permission to perform this action.")
    const row$ = required$.object$?.object_capabilities_$
    if (row$?.epoch && row$.epoch !== capabilitiesFor$(form$)?.epoch$())
        throw new Error("Access rights have changed. Try the command again.")
    throw new Error(row$?.reason || "This action is unavailable for this record.")
}

export function permittedCommands$<T extends Record<string,sys_ui_form_command | undefined>>(form$: RuntimeForm<any>,
    commands$: T, type$: number, main$?: md_persistent, write$ = TypeCapability.edit, posting$ = false): T {
    const keys$: Record<string,number> = {
        add_document$: TypeCapability.create, add_catalog$: TypeCapability.create, add_characteristic_definition$: TypeCapability.create,
        create_group$: TypeCapability.create, copy_object$: TypeCapability.create, add_register_record$: TypeCapability.create,
        edit_document$: TypeCapability.edit, edit_catalog$: TypeCapability.edit, edit_characteristic_definition$: TypeCapability.edit,
        edit_register_record$: TypeCapability.edit, view_object$: TypeCapability.view, toggle_deletion_mark$: TypeCapability.mark,
        delete_object$: TypeCapability.delete,
        // Independent register rows use the record-set write pipeline.
        delete_register_record$: TypeCapability.delete,
        post_object$: TypeCapability.post | (main$ && write$ === TypeCapability.create ? TypeCapability.create : 0),
        cancel_posting$: TypeCapability.unpost, save_object$: write$,
        accept_object$: posting$ ? write$ | TypeCapability.post : write$,
    }
    for (const [key$, command$] of Object.entries(commands$)) {
        if (!command$) continue
        const mask$ = keys$[key$]
        const required$: CapabilityRequirement$ | undefined = mask$ ? {type$, mask$, object$: mask$ === TypeCapability.create ? undefined : main$}
            : key$ in {find_references$: 1} ? {system$: SystemCapability.findReferences} : undefined
        if (!required$) continue
        command$.required_capability$ = required$
        if (!typeAllows$(form$,required$)) delete commands$[key$]
        else if (!allowsAction$(form$,required$)) {
            command$.action$ = undefined
            if (main$?.object_capabilities_$?.reason) command$.tooltip$ = main$.object_capabilities_$.reason
        }
    }
    return commands$
}
