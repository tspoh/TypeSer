import {type Guid, MAX_PREDEFINED_REF$} from "src/platform/core/constants"

const GUID_HEX_LENGTH$ = 32
const TYPE_HEX_LENGTH$ = 4
const PREDEFINED_REF_HEX_LENGTH$ = 5
const PREDEFINED_PREFIX_HEX_LENGTH$ = GUID_HEX_LENGTH$ - TYPE_HEX_LENGTH$ - PREDEFINED_REF_HEX_LENGTH$
const guidPattern$ = /^[0-9a-f]{32}$/

export const MAX_CONFIGURATION_TYPE_CODE$ = 0xFEFF

function guidFromHex$(hex$: string): Guid {
    return `${hex$.slice(0, 8)}-${hex$.slice(8, 12)}-${hex$.slice(12, 16)}-${hex$.slice(16, 20)}-${hex$.slice(20)}`
}

export function metadataTypeHex$(code$: number): string {
    if (!Number.isInteger(code$) || code$ < -0x8000 || code$ > 0xFFFF) {
        throw new Error(`Metadata type code must fit 16 bits: ${code$}`)
    }
    return (code$ & 0xFFFF).toString(16).padStart(TYPE_HEX_LENGTH$, "0")
}

export function normalizeGuid$(value$: string): Guid {
    const hex$ = value$.replaceAll("-", "")
    if (!guidPattern$.test(hex$)) throw new Error(`Invalid GUID: ${value$}`)
    return guidFromHex$(hex$)
}

export function metadataGuidTypeHex$(guid$: string): string {
    return normalizeGuid$(guid$).replaceAll("-", "").slice(-TYPE_HEX_LENGTH$)
}

export function metadataGuidWithType$(guid$: string, code$: number): Guid {
    const hex$ = normalizeGuid$(guid$).replaceAll("-", "")
    return guidFromHex$(hex$.slice(0, -TYPE_HEX_LENGTH$) + metadataTypeHex$(code$))
}

export function assertMetadataGuidType$(guid$: string, code$: number): Guid {
    const normalized$ = normalizeGuid$(guid$)
    const actualType$ = metadataGuidTypeHex$(normalized$)
    const expectedType$ = metadataTypeHex$(code$)
    if (actualType$ !== expectedType$) {
        throw new Error(`GUID metadata type ${actualType$} does not match code ${expectedType$}: ${normalized$}`)
    }
    return normalized$
}

export function predefinedGuid$(ref$: number, code$: number): Guid {
    if (!Number.isInteger(ref$) || ref$ < 0 || ref$ > MAX_PREDEFINED_REF$) {
        throw new Error(`Predefined reference must be an integer from 0 to ${MAX_PREDEFINED_REF$}: ${ref$}`)
    }
    const hex$ =
        "0".repeat(PREDEFINED_PREFIX_HEX_LENGTH$) +
        ref$.toString(16).padStart(PREDEFINED_REF_HEX_LENGTH$, "0") +
        metadataTypeHex$(code$)
    return guidFromHex$(hex$)
}

export function deserializeMetadataGuid$(value$: string | number, code$: number): Guid {
    return typeof value$ === "number"
        ? predefinedGuid$(value$, code$)
        : assertMetadataGuidType$(value$, code$)
}

export function compactPredefinedRef$(guid$: string): number | null {
    const hex$ = normalizeGuid$(guid$).replaceAll("-", "")
    if (!hex$.startsWith("0".repeat(PREDEFINED_PREFIX_HEX_LENGTH$))) return null
    return Number.parseInt(hex$.slice(PREDEFINED_PREFIX_HEX_LENGTH$, -TYPE_HEX_LENGTH$), 16)
}
