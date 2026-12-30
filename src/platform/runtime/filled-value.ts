import {isEmptyUuidValue$, type Md_root} from "src/platform/metadata/metadata"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import {isRef$} from "src/platform/runtime/impl-ref"

/** Leaf values are available during metadata initialization, before collection classes are built. */
export function fieldValueIsFilled$(value$: unknown, type$?: Md_root | null): boolean {
    if (value$ == null || isEmptyUuidValue$(value$, type$)) return false
    if (typeof value$ === "boolean") return true
    if (typeof value$ === "number") return value$ !== 0
    if (typeof value$ === "string") return value$.trim().length > 0
    if (value$ instanceof BlobValue$) return value$.changed$ ? value$.pending_data$ != null : value$.version$ > 0
    if (isRef$(value$)) return value$ !== value$.metadata_$.empty_value_$
    if (value$ instanceof Date) return value$.getUTCFullYear() !== 1 || value$.getUTCMonth() !== 0 || value$.getUTCDate() !== 1 || value$.getUTCHours() !== 0 || value$.getUTCMinutes() !== 0 || value$.getUTCSeconds() !== 0 || value$.getUTCMilliseconds() !== 0
    if (Array.isArray(value$)) return value$.length > 0
    return true
}
