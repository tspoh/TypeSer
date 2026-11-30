import {gAllOpenForms} from "src/platform/runtime/globals"
import type {Md_object, md_persistent} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"

export type DataChange$ = Ref<md_persistent> | Md_object

type DataChangeItem$ = {
    readonly metadata_$?: {readonly prototype?: DataChangeItem$}
    readonly child_items_$?: readonly unknown[]
    notify_changed_$?(change$: DataChange$): Promise<void> | void
}

/** Client-local equivalent of NotifyChanged: each interested item applies its update policy. */
export async function notifyChanged$(change$: DataChange$): Promise<void> {
    const visited$ = new Set<object>()
    const pending$: Promise<void>[] = []
    const visit$ = (value$: unknown): void => {
        if (!value$ || typeof value$ !== "object" && typeof value$ !== "function" || visited$.has(value$)) return
        visited$.add(value$)
        const item$ = value$ as DataChangeItem$
        const handler$ = item$.notify_changed_$ ?? item$.metadata_$?.prototype?.notify_changed_$
        if (handler$) pending$.push(Promise.resolve().then(() => Reflect.apply(handler$, item$, [change$])))
        item$.child_items_$?.forEach(visit$)
    }
    for (const form$ of gAllOpenForms as Set<{items$?: Record<string, unknown>}>) {
        Object.values(form$.items$ ?? {}).forEach(visit$)
    }
    for (const result$ of await Promise.allSettled(pending$)) {
        if (result$.status === "rejected") console.error("Data change notification failed; the write remains committed", result$.reason)
    }
}
