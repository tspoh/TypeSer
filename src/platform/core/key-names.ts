import type {DollarKey} from "src/platform/core/constants"

export const keyNames$ = new Proxy<Record<DollarKey, DollarKey>>({}, {
    get(_target$, key$) {
        return key$
    },
    set() {
        return false
    },
})
