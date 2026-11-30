import {PROXY_PATH, STORE_PATH} from "src/platform/core/constants"

export {browserRuntimeRequest$, fetchAny, fetchPost, type ConfigurationRequestContext$} from "src/platform/auth/browser-request"

export const {
    keys, create: createObject, defineProperty, getOwnPropertyDescriptor, assign,
    freeze, hasOwn, getPrototypeOf, setPrototypeOf, prototype: Object_prototype,
} = Object

export const createNullObjectIfUndefined = () => createObject(null)

export function getProxyPrototype(PATH: symbol) {
    const proxyPrototype = new Proxy({}, {
        get(target, prop, receiver) {
            return prop === PATH
                ? undefined
                : prop === "toString"
                    ? () => (receiver[PATH] ?? []).join(".")
                : typeof prop === "symbol"
                    ? Reflect.get(target, prop, receiver)
                    : defineProperty(createObject(proxyPrototype), PATH, {
                        value: [...receiver[PATH] ?? [], prop],
                        enumerable: false,
                        configurable: false,
                        writable: false,
                    })
        },
        set() {
            return false
        },
    })
    return proxyPrototype
}

type EnumerableStringKey<T extends object> = Extract<keyof T, string>

export function valuesIncludingInherited<T extends object>(obj: T): T[EnumerableStringKey<T>][] {
    const result: T[EnumerableStringKey<T>][] = []
    for (const key in obj) result.push(obj[key])
    return result
}

export function entriesIncludingInherited<T extends object>(obj: T): [EnumerableStringKey<T>, T[EnumerableStringKey<T>]][] {
    const result: [EnumerableStringKey<T>, T[EnumerableStringKey<T>]][] = []
    for (const key in obj) result.push([key, obj[key]])
    return result
}

export function defineOwnPropertyValues<ObjectType extends object>(obj: ObjectType, props: Record<string, any>, writable= false, enumerable= false, configurable= false): ObjectType {
    for (const key in props) defineProperty(obj, key, {value: props[key], writable, enumerable, configurable })
    return obj
}
export function hasOneOfOwn(obj: object, props: object): boolean {
    for (const key in props) if (hasOwn(obj, key)) return true;
    return false
}
export function defineOwnSymbolObjectStorage<T extends object>(obj: T){
    return defineProperty(obj, STORE_PATH, {value: createNullObjectIfUndefined(), enumerable:false, writable:false, configurable:false}) as T &{[STORE_PATH]:any}
}

export const freezeAll = (...obj: any[]) => {
    for (const objElement of obj) {
        freeze(objElement)
    }
};

export function isString(value: unknown): value is string {
    return typeof value === "string";
}

export function isNumber(value: unknown): value is number {
    return typeof value === "number";
}

export function proxyPath$(value$: unknown): string[] | undefined {
    return (value$ as {[PROXY_PATH]?: string[]} | null | undefined)?.[PROXY_PATH]
}

export function storeOf$<Storage extends object>(value$: {readonly [STORE_PATH]: Storage}): Storage {
    return value$[STORE_PATH]
}

export type CanonicalValueGuard$ = () => boolean

type OwnedStorage$ = Record<string, unknown> & {canonical_value_guard_$?: CanonicalValueGuard$}
type OwnedCollection$ = {
    copy_owned_collection_$(copyValue$: (value$: unknown) => unknown, guard$?: CanonicalValueGuard$, register$?: (copy$: unknown) => void): unknown
}

export function canonicalValueGuard$(value$: unknown, storagePath$ = STORE_PATH): CanonicalValueGuard$ | undefined {
    return value$ && typeof value$ === "object"
        ? (value$ as Record<symbol, OwnedStorage$>)[storagePath$]?.canonical_value_guard_$
        : undefined
}

/** Copy only platform-owned embedded storage/collections, keeping atomic values intact. */
export function copyCanonicalOwnedValue$(
    value$: unknown,
    atomic$: (value$: object) => boolean,
    guard$?: CanonicalValueGuard$,
    copies$ = new Map<object, unknown>(),
): unknown {
    if (!value$ || typeof value$ !== "object" || !Object.hasOwn(value$, STORE_PATH) || atomic$(value$)) return value$
    if (copies$.has(value$)) return copies$.get(value$)
    const copyValue$ = (child$: unknown) => copyCanonicalOwnedValue$(child$, atomic$, guard$, copies$)
    if (typeof (value$ as Partial<OwnedCollection$>).copy_owned_collection_$ === "function") {
        const copy$ = (value$ as OwnedCollection$).copy_owned_collection_$(copyValue$, guard$, copy$ => copies$.set(value$, copy$))
        copies$.set(value$, copy$)
        return copy$
    }
    const sourceStorage$ = (value$ as Record<symbol, OwnedStorage$>)[STORE_PATH]
    const copy$ = Object.create(Object.getPrototypeOf(value$)) as Record<symbol, OwnedStorage$>
    copies$.set(value$, copy$)
    const storage$: OwnedStorage$ = Object.create(null)
    for (const key$ of Object.keys(sourceStorage$)) {
        if (key$ in {canonical_value_guard_$: 1, owner_item_version_updates_$: 1}) continue
        storage$[key$] = copyValue$(sourceStorage$[key$])
    }
    if (guard$) storage$.canonical_value_guard_$ = guard$
    for (const key$ of Reflect.ownKeys(value$)) {
        const descriptor$ = Object.getOwnPropertyDescriptor(value$, key$)!
        Object.defineProperty(copy$, key$, key$ === STORE_PATH ? {...descriptor$, value: storage$} : descriptor$)
    }
    if (Object.isFrozen(value$)) Object.freeze(copy$)
    return copy$
}
