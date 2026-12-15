export {checkErpControls$} from "./erp-controls-checks"
export {checkChoicePolicies$} from "./choice-policy-checks"
export {checkFamilyReferenceUnions$} from "./family-reference-checks"
import {checkFormHeightUnits$} from "./form-height-units-checks"
import {configuration} from "../../../solutions.demo/empty_template/md"
import {forms} from "../../../solutions.demo/empty_template/md-forms"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_field, attr_scalar_ref_union, md_root, sys_bool, sys_bool_null} from "src/platform/metadata/metadata"
import {sys_ui_form} from "src/platform/ui/model/ui-forms"
import {sys_ui_f_field, sys_ui_f_field_label, sys_ui_f_field_picture, sys_ui_f_group_usual, sys_ui_f_item, sys_ui_font, sys_ui_form_command, sys_ui_picture} from "src/platform/ui/model/ui-items"
import {sys_ui_f_map} from "src/platform/ui/map/Map"
import {checkFormWidthSerialization$, checkFormWidthUnits$} from "./form-width-units-checks"
import {checkMapProvider$} from "./map-provider-checks"

export {checkTableFooter$, checkWindowSelection$} from "./table-footer-checks"
export {checkHierarchyNullValues$} from "./hierarchy-null-checks"
export {checkPlatformUtilities$} from "./utility-checks"
export {checkGroupLayout$} from "./group-layout-checks"
export {checkDynamicViewBranchIndex$} from "./dynamic-view-branch-index-checks"
export {checkNumberMaterialization$} from "./number-materialization-checks"
export {checkPersistentUnionMaterialization$} from "./persistent-union-materialization-checks"
export {checkPersistentWriteRace$} from "./persistent-write-race-checks"
export {checkReactiveScan$} from "./reactive-scan-checks"
export {checkRefWriteBoundary$} from "./ref-write-boundary-checks"
export {checkReviewTree$} from "./review-tree-checks"
export {checkInMemoryTreeSort$} from "./in-memory-tree-sort-checks"
export {checkSourceAuthoringSave$} from "./source-authoring-save-checks"
export {checkTableColumnResize$} from "./table-column-resize-checks"
export {checkTemporalWireMaterialization$} from "./temporal-wire-materialization-checks"

export function initializeFixtures() {
    initMetadata(configuration, true, forms)
}

export function checkBooleanProperties$() {
    const passed$: string[] = []
    // Existing numeric payloads contain plain booleans. The map toggle reports live open/closed state.
    const binary$ = new Set([sys_ui_f_field.fields_$.use_always$, sys_ui_f_group_usual.fields_$.padding_enabled$, sys_ui_f_map.fields_$.map_open$])
    if (sys_ui_f_field.fields_$.use_always$.code$ !== 1 || sys_ui_f_group_usual.fields_$.padding_enabled$.code$ !== 1001 ||
        sys_ui_f_field.fields_$.use_always$.valueToJSON$(true, "0") !== true ||
        sys_ui_f_group_usual.fields_$.padding_enabled$.valueToJSON$(true, "0") !== true) {
        throw Error("Keep the existing field and group Boolean payloads readable under their numeric IDs")
    }
    for (const type$ of Object.values(md_root.children)) {
        if (!(type$ === attr_field || type$.prototype instanceof attr_field || type$ === sys_ui_form ||
            type$ === sys_ui_form_command || type$ === sys_ui_picture || type$ === sys_ui_f_item || type$.prototype instanceof sys_ui_f_item)) continue
        for (const property$ of Object.values(type$.fields_$)) {
            if (property$.value_type$ !== sys_bool && property$.value_type$ !== sys_bool_null) continue
            const label$ = type$.name + "." + property$.name$
            if (binary$.has(property$)) continue
            if (property$.value_type$ !== sys_bool_null || !(property$ instanceof attr_scalar_ref_union))
                throw Error(label$ + " needs Auto / Yes / No or a documented binary contract")
            passed$.push(label$)
        }
    }
    const group$ = sys_ui_f_group_usual.adjust_value$({})
    if (group$.show_title$ !== null) throw Error("An omitted group title setting must be Auto")
    group$.show_title$ = true
    group$.show_title$ = false
    if (group$.show_title$ !== false) throw Error("An explicit No must survive a form item edit")
    group$.show_title$ = null
    if (group$.show_title$ !== null) throw Error("Clearing a form item setting must restore Auto")
    return passed$
}

export function checkFormWidths$() {
    return [...checkFormHeightUnits$(), ...checkFormWidthUnits$(), ...checkFormWidthSerialization$({
        label$: sys_ui_f_field_label, picture$: sys_ui_f_field_picture, font$: sys_ui_font, form$: sys_ui_form,
    })]
}

export function checkMap$() {
    return checkMapProvider$(document.createElement("div"))
}
