export {checkErpControls$} from "./erp-controls-checks"
export {checkChoicePolicies$} from "./choice-policy-checks"
export {checkFamilyReferenceUnions$} from "./family-reference-checks"
import {checkFormHeightUnits$} from "./form-height-units-checks"
import {configuration} from "../../../solutions.demo/empty_template/md"
import {forms} from "../../../solutions.demo/empty_template/md-forms"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {sys_ui_form} from "src/platform/ui/model/ui-forms"
import {sys_ui_f_field_label, sys_ui_f_field_picture, sys_ui_font} from "src/platform/ui/model/ui-items"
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

export function checkFormWidths$() {
    return [...checkFormHeightUnits$(), ...checkFormWidthUnits$(), ...checkFormWidthSerialization$({
        label$: sys_ui_f_field_label, picture$: sys_ui_f_field_picture, font$: sys_ui_font, form$: sys_ui_form,
    })]
}

export function checkMap$() {
    return checkMapProvider$(document.createElement("div"))
}
