import {md_document_numerator, md_number, md_string, sys_codes_periodicity, sys_uuid, type Md_root} from "src/platform/metadata/metadata";
import {effectiveNumberQualifiers$} from "src/platform/metadata/impl-metadata";

export function numberingCodeType$(type$: Md_root | null | undefined): boolean {
    return !!type$ && (type$ !== sys_uuid && type$.prototype instanceof md_string ||
        type$.prototype instanceof md_number && effectiveNumberQualifiers$(type$ as typeof md_number).precision$ === 0)
}

export function documentPeriodName$(period$: sys_codes_periodicity): string {
    for (const [name$, value$] of Object.entries(sys_codes_periodicity.values_$))
        if (value$ === period$) return name$.slice(0, -1)
    throw new Error("Invalid document numbering periodicity")
}

export function validateNumerator$(value$: md_document_numerator): void {
    if (!numberingCodeType$(value$.code_type$))
        throw new Error("Document numerator " + value$.predefined_name$ + " requires a concrete string or integer code type")
    documentPeriodName$(value$.codes_periodicity$)
}

export function validateDocumentNumerator$(document$: Md_root, codeType$: Md_root | null | undefined,
    choice$: unknown, available$: ReadonlySet<unknown>): void {
    if (!(choice$ instanceof md_document_numerator)) return
    const prefix$ = document$.name$ + ": document numerator " + choice$.predefined_name$
    if (!available$.has(choice$)) throw new Error(prefix$ + " is unavailable or marked for deletion")
    if (!codeType$ || codeType$ !== choice$.code_type$)
        throw new Error(prefix$ + " requires " + (choice$.code_type$?.name$ || "<missing>") +
            ", document code$ has type " + (codeType$?.name$ || "<missing>"))
}
