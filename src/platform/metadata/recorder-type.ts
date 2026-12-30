import {isSubtype$} from "src/platform/core/utils"
import {md_document, md_ref_union, type Md_document, type Md_root} from "src/platform/metadata/metadata"

export function recorderDocumentMembers$(type$: Md_root | null | undefined): readonly Md_document[] {
    const members$ = type$ !== md_ref_union && isSubtype$(type$, md_ref_union) ? type$.types_$ : [type$]
    return members$?.every((member$): member$ is Md_document =>
        member$ !== md_document && isSubtype$(member$, md_document)) ? members$ : []
}

export function isValidRecorderType$(type$: Md_root | null | undefined): boolean {
    return recorderDocumentMembers$(type$).length > 0
}
