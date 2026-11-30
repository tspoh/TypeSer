import type {IconifyIcon} from "@iconify/types"
import fileOutline from "@iconify-icons/mdi/file-outline"
import fileDocumentOutline from "@iconify-icons/mdi/file-document-outline"
import folderOutline from "@iconify-icons/mdi/folder-outline"
import folderOpenOutline from "@iconify-icons/mdi/folder-open-outline"
import {keyNames$} from "src/platform/core/key-names"
import {md_document, md_enum, type Md_root} from "src/platform/metadata/metadata"
import {postingField$, standardObjectType$} from "src/platform/runtime/persistent-standard-commands"

export function standardPictureFields$(type$: Md_root | undefined) {
    if (!type$ || !(standardObjectType$(type$) || type$.prototype instanceof md_enum)) return []
    return [keyNames$.is_group$, keyNames$.is_deleted$, keyNames$.predefined_name$, postingField$(type$)?.name$]
        .filter((name$): name$ is string => !!name$)
}

export function standardRowPictureIndex$(row$: object, type$: Md_root | undefined) {
    const field$ = postingField$(type$)
    return (Reflect.get(row$, keyNames$.is_group$) === true ? 1 : 0) |
        (Reflect.get(row$, keyNames$.is_deleted$) === true ? 2 : 0) |
        (Reflect.get(row$, keyNames$.predefined_name$) ? 4 : 0) |
        (field$ && Reflect.get(row$, field$.name$) === true ? 8 : 0)
}

export function standardRowPicture$(type$: Md_root, index$: number, expanded$: boolean) {
    const folder$ = !!(index$ & 1), marked$ = !!(index$ & 2), predefined$ = !!(index$ & 4), posted$ = !!(index$ & 8)
    const document$ = type$ === md_document || type$.prototype instanceof md_document
    const base$ = folder$ ? expanded$ ? folderOpenOutline : folderOutline : document$ ? fileDocumentOutline : fileOutline
    const overlay$ = marked$ ? '<circle cx="18" cy="17" r="6" fill="#b32332"/><path d="m15 14 6 6m0-6-6 6" stroke="white" stroke-width="2"/>'
        : posted$ ? '<circle cx="18" cy="17" r="6" fill="#20733a"/><path d="m14 17 3 3 5-6" fill="none" stroke="white" stroke-width="2"/>' : ""
    const pin$ = predefined$ ? '<path d="m4 1 1.4 2.8 3 .4-2.2 2.1.5 3L4 7.9 1.3 9.3l.5-3L0 4.2l2.7-.4z" fill="#528dda"/>' : ""
    const icon$: IconifyIcon = pin$ || overlay$ ? {...base$, body: base$.body + pin$ + overlay$} : base$
    const label$ = [predefined$ ? "Predefined" : "", folder$ ? expanded$ ? "Open folder" : "Folder" : document$ ? "Document" : "Item",
        marked$ ? "Marked for deletion" : posted$ ? "Posted" : document$ && postingField$(type$) ? "Unposted" : ""].filter(Boolean).join(" · ")
    return {icon$, label$}
}
