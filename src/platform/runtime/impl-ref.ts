import {storeOf$, createObject, defineProperty, freezeAll, hasOwn, copyCanonicalOwnedValue$, type CanonicalValueGuard$} from "src/platform/core/helpers"
import {STORE_PATH, type Guid, MAX_PREDEFINED_REF$, STR_conf_mode_$, STR_ref_$, STR_ref_guid_$} from "src/platform/core/constants"
import {md_persistent, type Md_persistent, type Md_root, md_root, sys_enum} from "src/platform/metadata/metadata";

export function copyRefOwnedValue$(value$: unknown, guard$?: CanonicalValueGuard$): unknown {
    return copyCanonicalOwnedValue$(value$, value$ => {
        if (isRef$(value$) || value$ instanceof sys_enum) return true
        const type$ = (value$ as {metadata_$?: Md_root}).metadata_$
        return !!type$ && (value$ === type$.empty_value_$ || Object.values(type$.values_$ ?? {}).includes(value$ as md_root))
    }, guard$)
}

/** Registered nonpersistent values keep singleton identity and own their child graph. */
export function ownCanonicalSingletonFields$(value$: md_root): void {
    const storage$ = (value$ as unknown as Record<symbol, Record<string, unknown>>)[STORE_PATH]
    const guard$ = () => !(__IS_DEV__ && value$.metadata_$[STORE_PATH][STR_conf_mode_$])
    for (const name$ of Object.keys(storage$)) {
        if (name$ in {canonical_value_guard_$: 1}) continue
        storage$[name$] = copyRefOwnedValue$(storage$[name$], guard$)
    }
    storage$.canonical_value_guard_$ = guard$
}

type StoredPersistentTarget<T extends md_persistent = md_persistent> = T & {
    readonly [STORE_PATH]: Record<string, unknown>
}

export type ReadonlyRefTarget$<T extends md_persistent> = Readonly<Omit<T, "ref$" | "ref_target_$" | "write_$" | "delete_$">> & {
    readonly ref$: Ref<T>
    readonly ref_target_$: ReadonlyRefTarget$<T>
}

export type Ref<T extends md_persistent> = Readonly<Omit<T, "ref$" | "ref_guid_$" | "ref_target_$" | "write_$" | "delete_$">> & {
    readonly ref$: Ref<T>
    readonly ref_guid_$: Guid
    readonly ref_target_$: ReadonlyRefTarget$<T>
    readonly get_object_$: () => Promise<T | undefined>
}

export function isRef$(value$: unknown): value$ is Ref<md_persistent> {
    return  (value$ instanceof md_persistent)&& !hasOwn(value$, STORE_PATH)
}

type ReferenceValue$ = Ref<md_persistent> | md_persistent

/** The wire UUID includes its metadata type, also for a typed empty reference. */
export function refGuid$(ref$: ReferenceValue$): Guid
export function refGuid$(ref$: ReferenceValue$ | null | undefined): Guid | undefined
export function refGuid$(ref$: ReferenceValue$ | null | undefined): Guid | undefined {
    return ref$?.ref$.ref_guid_$
}

export function isEmptyRef$(ref$: ReferenceValue$ | null | undefined): boolean {
    return ref$ == null || ref$.ref$ === ref$.metadata_$.empty_value_$
}

export function sameRef$(left$: ReferenceValue$ | null | undefined, right$: ReferenceValue$ | null | undefined): boolean {
    if (left$ == null || right$ == null) return left$ == null && right$ == null
    return left$.metadata_$ === right$.metadata_$ && refGuid$(left$) === refGuid$(right$)
}

export function refTarget$<T extends md_persistent>(value$: Ref<T>): T {
    return Object.getPrototypeOf(value$) as T
}

/** Canonical cache receivers are read-only; only a nonempty DBA target is editable. */
export function isReadonlyPersistentReceiver$(value$: unknown, storagePath$: symbol = STORE_PATH): boolean {
    if (!(value$ instanceof md_persistent)) return false
    const storage$ = (value$ as unknown as Record<symbol, Record<string, unknown>>)[storagePath$]
    const ref$ = storage$?.ref$
    if (!isRef$(ref$)) return false
    if (Object.is(value$, ref$)) return true
    if (refTarget$(ref$)[STORE_PATH] !== storage$) return false
    const type$ = ref$.metadata_$
    return ref$ === type$.empty_value_$ || !(__IS_DEV__ && type$[STORE_PATH][STR_conf_mode_$])
}

export function persistentGuid$(value$: object): Guid | undefined {
    if (isRef$(value$)) return value$.ref_guid_$ || undefined
    const storedRef$ = (value$ as Partial<StoredPersistentTarget>)[STORE_PATH]?.[STR_ref_$]
    return isRef$(storedRef$) ? storedRef$.ref_guid_$ || undefined : undefined
}

export type RefTargetFieldPatch$ = {
    readonly name$: string
    readonly value$?: unknown
    readonly delete$?: boolean
}

/** Zero/absent runtime codes may use the source code during bootstrap. */
export function persistentReferenceTypeCode$(type$: Md_root, label$ = "Reference"): number {
    function validate$(code$: unknown): void {
        if (code$ !== undefined && (typeof code$ !== "number" || !Number.isInteger(code$) || code$ < -0x8000 || code$ > 0xffff)) {
            throw new Error(`${label$} type has no 16-bit code`)
        }
    }
    const runtimeCode$ = type$.code$
    validate$(runtimeCode$)
    if (runtimeCode$ !== undefined && runtimeCode$ !== 0) return runtimeCode$
    const spec$ = type$.spec_$
    const sourceValues$ = spec$?.staticFieldValues$
    const sourceCode$ = typeof sourceValues$ === "function" ? sourceValues$.call(spec$).code$ : undefined
    validate$(sourceCode$)
    return sourceCode$ ?? 0
}

/** Field values may select a concrete typed-empty reference. */
export function strictReferenceGuidForType$<Class extends Md_persistent>(
    type$: Class,
    value$: unknown,
    label$ = "Reference",
): Guid {
    if (typeof value$ !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value$)) {
        throw new Error(`${label$} must be a canonical UUID`)
    }
    const code$ = persistentReferenceTypeCode$(type$, label$)
    const hex$ = value$.replaceAll("-", "")
    const expectedSuffix$ = (code$ & 0xffff).toString(16).padStart(4, "0")
    if (hex$.slice(-4) !== expectedSuffix$) {
        throw new Error(`${label$} has type suffix ${hex$.slice(-4)}; expected ${expectedSuffix$}`)
    }
    return value$ as Guid
}

/** Object identity operations always require a nonempty reference. */
export function strictPersistentGuidForType$<Class extends Md_persistent>(
    type$: Class,
    value$: unknown,
    label$ = "Reference",
): Guid {
    const guid$ = strictReferenceGuidForType$(type$, value$, label$)
    if (/^0{28}[0-9a-f]{4}$/.test(guid$.replaceAll("-", ""))) {
        throw new Error(`${label$} must not be an empty reference`)
    }
    return guid$
}

export function hydrateRefTargetFields$<T extends md_persistent>(
    ref$: Ref<T>,
    patches$: Iterable<RefTargetFieldPatch$>,
): void {
    const storage$ = storeOf$(refTarget$(ref$)) as Record<string, unknown>
    const guard$ = () => isReadonlyPersistentReceiver$(refTarget$(ref$))
    const ownedPatches$ = Array.from(patches$, patch$ => patch$.delete$ ? patch$ :
        {...patch$, value$: copyRefOwnedValue$(patch$.value$, guard$)})
    for (const patch$ of ownedPatches$) {
        if (patch$.delete$) delete storage$[patch$.name$]
        else storage$[patch$.name$] = patch$.value$
    }
}

export function refKnownVersion$<T extends md_persistent>(ref$: Ref<T>): number {
    const target$ = refTarget$(ref$)
    const presentationVersion$ = (storeOf$(target$) as Record<string, unknown>).presentation_version
    return Math.max(target$.version$, typeof presentationVersion$ === "number" ? presentationVersion$ : 0)
}

// React cells that render a reference outside a bound form path subscribe to that identity only.
const presentationListeners$ = new WeakMap<Ref<md_persistent>, Set<() => void>>()
export function subscribeRefPresentation$(ref$: Ref<md_persistent>, changed$: () => void) {
    const listeners$ = presentationListeners$.get(ref$) ?? new Set<() => void>()
    listeners$.add(changed$)
    presentationListeners$.set(ref$, listeners$)
    return () => {
        listeners$.delete(changed$)
        if (!listeners$.size) presentationListeners$.delete(ref$)
    }
}

export function notifyRefPresentation$(ref$: Ref<md_persistent>) {
    presentationListeners$.get(ref$)?.forEach(changed$ => changed$())
}

/** Version zero is a valid published presentation, including for a newly seeded row. */
export function refPresentationLoaded$(ref$: Ref<md_persistent>): boolean {
    return Object.hasOwn(storeOf$(refTarget$(ref$)), "presentation_version")
}

export function hydrateVersionedRefPresentation$<T extends md_persistent>(
    ref$: Ref<T>, version$: number, patches$: Iterable<RefTargetFieldPatch$>,
): boolean {
    if (version$ < refKnownVersion$(ref$)) return false
    hydrateRefTargetFields$(ref$, patches$)
    const storage$ = storeOf$(refTarget$(ref$)) as Record<string, unknown>
    storage$.presentation_version = version$
    notifyRefPresentation$(ref$)
    return true
}

export function persistentTypeByCode$(typeCode$: number, allows$: (type$: Md_root) => boolean, resolutionRoot$?: Md_root) {
    const queue$ = resolutionRoot$ && resolutionRoot$ !== md_root ? [resolutionRoot$, md_root] : [md_root]
    const visited$ = new Set<Md_root>()
    let result$: Md_root | null = null
    for (let index$ = 0; index$ < queue$.length; index$++) {
        const type$ = queue$[index$]
        if (visited$.has(type$)) continue
        visited$.add(type$)
        queue$.push(...Object.values(type$.children ?? {}))
        if (type$ === md_persistent || !(type$.prototype instanceof md_persistent)) continue
        if ((type$.code$ & 0xFFFF) !== typeCode$ || !allows$(type$)) continue
        if (result$ && result$ !== type$) throw new Error(`Ambiguous reference type code ${typeCode$.toString(16).padStart(4, "0")}`)
        result$ = type$
    }
    return result$ as (Md_persistent & {getRef$(value$: string): unknown}) | null
}


export function getRef$<Class extends Md_persistent>(
    type$: Class,
    value$?: string | number | Ref<InstanceType<Class>>
): Ref<InstanceType<Class>> {

    type T = InstanceType<Class>
    const instances$ = type$.instances_$ as Map<Guid, Ref<md_persistent>>;

    const code$ = persistentReferenceTypeCode$(type$)
    const empty$ = type$.empty_value_$ as Ref<T>
    if (isRef$(value$)) {
        if (value$ === empty$) return empty$
        if (!value$.ref_guid_$) return empty$
        value$ = value$.ref_guid_$
    }
    if (value$ === undefined || value$ === null || value$ === "" || value$ === 0) return empty$

    let guid$: Guid
    try {
        let hex$: string
        if (typeof value$ === "number") {
            if (!Number.isInteger(value$) || value$ < 0 || value$ > MAX_PREDEFINED_REF$) {
                return empty$
            }
            hex$ = "0".repeat(23) +
                value$.toString(16).padStart(5, "0") +
                (code$ & 0xFFFF).toString(16).padStart(4, "0")
        } else {
            hex$ = value$.replaceAll("-", "").toLowerCase()
            if (!/^[0-9a-f]{32}$/.test(hex$)) throw new Error(`Invalid GUID: ${value$}`)
            if (/^0{28}/.test(hex$)) return empty$
            guid$ = `${hex$.slice(0, 8)}-${hex$.slice(8, 12)}-${hex$.slice(12, 16)}-${hex$.slice(16, 20)}-${hex$.slice(20)}`
            const cached$ = instances$.get(guid$)
            if (cached$ instanceof type$) return cached$ as unknown as Ref<T>
            const confMode$ = __IS_DEV__ && !!(type$ as any)[STORE_PATH]?.[STR_conf_mode_$]
            const expectedTypeHex$ = (code$ & 0xFFFF).toString(16).padStart(4, "0")
            if (!confMode$ && hex$.slice(-4) !== expectedTypeHex$) return empty$
        }
        guid$ ??= `${hex$.slice(0, 8)}-${hex$.slice(8, 12)}-${hex$.slice(12, 16)}-${hex$.slice(16, 20)}-${hex$.slice(20)}`
    } catch {
        return empty$
    }
    const cached$ = instances$.get(guid$)
    if (cached$) return cached$ as Ref<T>

    const target$ = type$.adjust_value$() as T & StoredPersistentTarget
    const ref$ = createObject(target$) as Ref<T>
    defineProperty(ref$, STR_ref_guid_$, {value: guid$, enumerable: false})
    ;(storeOf$(target$) as Record<string, unknown>)[STR_ref_$] = ref$
    freezeAll(target$,ref$)
    instances$.set(guid$, ref$ as Ref<md_persistent>)
    for (let ancestor$ = Object.getPrototypeOf(type$) as Md_persistent | undefined;
         ancestor$ && (ancestor$ === md_persistent || ancestor$.prototype instanceof md_persistent);
         ancestor$ = Object.getPrototypeOf(ancestor$) as Md_persistent | undefined) {
        (ancestor$.instances_$ as Map<Guid, Ref<md_persistent>>).set(guid$, ref$ as Ref<md_persistent>)
    }
    return ref$
}

class RefRuntime {
    static [Symbol.hasInstance](value$: unknown) {
        return isRef$(value$)
    }

    constructor() {
        throw new Error("Use persistent metadata getRef$()")
    }
}

export const Ref = RefRuntime as unknown as {
    new<T extends md_persistent>(): Ref<T>
    readonly prototype: RefRuntime
}
