import {keyNames$} from "src/platform/core/key-names"
import {formatTemporal$} from "src/platform/core/format"
import {md_temporal, type Md_root} from "src/platform/metadata/metadata"

export function tableCellText$(value$: unknown, type$: Md_root | undefined, fieldName$?: string): string {
    if (fieldName$ === keyNames$.code$ && typeof value$ === "number" && Number.isInteger(value$)) return String(value$)
    if (value$ instanceof Date && type$ && (type$ === md_temporal || type$.prototype instanceof md_temporal)) {
        return formatTemporal$(value$, type$ as typeof md_temporal, "table")
    }
    return type$?.format_value_$(value$) ?? String(value$ ?? "")
}
