import type {Md_accounting_register, Md_accumulation_register, Md_independent_info_register, Md_info_register, Md_turnover_register} from "src/platform/metadata/metadata"

export function isSubtype$<Base extends Function & {prototype: object}>(type$: unknown, base$: Base): type$ is Base {
    return type$ === base$ || typeof type$ === "function" && type$.prototype instanceof base$
}

export function isRegisterClass$(type$: unknown): type$ is Md_info_register | Md_independent_info_register | Md_accumulation_register | Md_turnover_register | Md_accounting_register {
    return typeof type$ === "function" && (type$ as {readonly is_register_class_$?: unknown}).is_register_class_$ === true
}

export function errorMessage$(error$: unknown, fallback$?: string): string {
    return error$ instanceof Error ? error$.message : fallback$ ?? String(error$)
}

export function stopEvent$(event$: Pick<Event, "preventDefault" | "stopPropagation">): void {
    event$.stopPropagation()
    event$.preventDefault()
}

export function listen$<Key extends keyof WindowEventMap>(
    target$: Window, type$: Key, listener$: (event$: WindowEventMap[Key]) => void, options$?: boolean | AddEventListenerOptions,
): () => void
export function listen$<Key extends keyof DocumentEventMap>(
    target$: Document, type$: Key, listener$: (event$: DocumentEventMap[Key]) => void, options$?: boolean | AddEventListenerOptions,
): () => void
export function listen$<Key extends keyof HTMLElementEventMap>(
    target$: HTMLElement, type$: Key, listener$: (event$: HTMLElementEventMap[Key]) => void, options$?: boolean | AddEventListenerOptions,
): () => void
export function listen$(target$: EventTarget, type$: string, listener$: EventListenerOrEventListenerObject, options$?: boolean | AddEventListenerOptions): () => void
export function listen$(target$: EventTarget, type$: string, listener$: EventListenerOrEventListenerObject, options$?: boolean | AddEventListenerOptions): () => void {
    target$.addEventListener(type$, listener$, options$)
    const capture$ = typeof options$ === "boolean" ? options$ : options$?.capture
    return () => target$.removeEventListener(type$, listener$, capture$)
}
