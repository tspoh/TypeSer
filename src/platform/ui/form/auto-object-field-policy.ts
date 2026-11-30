import {fieldAppliesToObject$} from "src/platform/metadata/hierarchy"
import {attr_standard, type Md_root, type attr_field, isSharedScalar$, md_blob, sys_blob_mode} from "src/platform/metadata/metadata"
import {postingField$} from "src/platform/runtime/persistent-standard-commands"

export function isAutoObjectFieldVisible$(field$: attr_field, includeDataBlob$ = false, owner$?: Md_root, isGroup$ = false) {
    if (!fieldAppliesToObject$(field$, owner$, isGroup$)) return false
    if ((field$ instanceof attr_standard && field$.name$ in {is_group$: 1, is_deleted$: 1}) || field$ === postingField$(owner$)) return false
    const type$ = field$.value_type$
    if (isSharedScalar$(type$)) return false
    if (type$ && (type$ === md_blob || type$.prototype instanceof md_blob)) {
        const mode$ = (type$ as typeof md_blob).mode$
        return mode$ === sys_blob_mode.picture$ || includeDataBlob$ && mode$ === sys_blob_mode.data$
    }
    return !(field$.name$ in {predefined_name$: 1, ref$: 1, version$: 1})
}
