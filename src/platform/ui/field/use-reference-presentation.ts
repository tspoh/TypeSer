import {useCallback, useSyncExternalStore} from "react"
import {subscribeRefPresentation$, type Ref} from "src/platform/runtime/impl-ref"
import type {md_persistent} from "src/platform/metadata/metadata"

export function useReferencePresentation$(ref$?: Ref<md_persistent>) {
    const subscribe$ = useCallback((changed$: () => void) =>
        ref$ ? subscribeRefPresentation$(ref$, changed$) : () => {}, [ref$])
    return useSyncExternalStore(subscribe$, () => ref$ && String(ref$))
}
