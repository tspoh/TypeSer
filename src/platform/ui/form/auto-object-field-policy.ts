import {isSubtype$} from "src/platform/core/utils"
import {fieldAppliesToObject$} from "src/platform/metadata/hierarchy"
import {attr_standard, type Md_root, type attr_field, isSharedScalar$, md_blob, md_boolean, md_number, sys_blob_mode, sys_bool_null, sys_boolean_mode, sys_number_mode} from "src/platform/metadata/metadata"
import {ui_enum_check_box_variant} from "src/platform/ui/model/ui-enums"
import {postingField$} from "src/platform/runtime/persistent-standard-commands"

/** Choose by declared type, so a mixed union keeps its type picker even when its current value is boolean. */
export function autoCheckBoxProps$(type$: unknown) {
    if (isSubtype$(type$, md_boolean)) {
        if (type$.mode$ === sys_boolean_mode.choice$) return
        if (type$.mode$ === sys_boolean_mode.switch$)
            return {three_state$: false, check_box_variant$: ui_enum_check_box_variant.switch$}
        return {three_state$: false}
    }
    if (isSubtype$(type$, sys_bool_null) || isSubtype$(type$, md_number) && type$.mode$ === sys_number_mode.checkbox$)
        return {three_state$: true}
}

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
