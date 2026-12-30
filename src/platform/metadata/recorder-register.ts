import {standardAttributeIds} from "src/platform/core/constants";
import {compactPredefinedRef$} from "src/platform/core/guid";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {isSubtype$} from "src/platform/core/utils";
import {isValidRecorderType$, recorderDocumentMembers$} from "src/platform/metadata/recorder-type"
export {isValidRecorderType$, recorderDocumentMembers$} from "src/platform/metadata/recorder-type"
import {validateAccountingRegister$} from "src/platform/metadata/accounting-register";
import {
    attr_ref, attr_ref_union, attr_scalar, attr_scalar_ref_union, attr_standard,
    md_accounting_register, md_accumulation_register, md_blob, md_info_register, md_independent_info_register, md_number, md_ref_union, md_turnover_register,
    isSharedScalar$, sys_register_boundary, sys_register_document_position,
    sys_info_register_field_kind, sys_info_register_periodicity, sys_number_mode,
    type attr_field, type MetadataScope$, type Md_root, type PostingRegister$,
} from "src/platform/metadata/metadata";
import {isRef$, sameRef$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref";

export function isRecorderRegister$(type$: Md_root): type$ is PostingRegister$ {
    const base$ = Object.getPrototypeOf(type$)
    return base$ === md_info_register || base$ === md_accumulation_register || base$ === md_turnover_register || base$ === md_accounting_register
}

function isStoredRegisterRole$(field$: attr_field): boolean {
    return field$ instanceof attr_scalar || field$ instanceof attr_ref ||
        field$ instanceof attr_ref_union || field$ instanceof attr_scalar_ref_union
}

export function validateRecorderRegister$(type$: Md_root, fields$ = valuesIncludingInherited(type$.fields_$ ?? {}), scope$: MetadataScope$ = "configuration"): void {
    if (!isRecorderRegister$(type$)) return
    const base$ = Object.getPrototypeOf(type$)
    if (base$ === md_accounting_register) {
        validateAccountingRegister$(type$, fields$, scope$)
        return
    }
    const recorder$ = fields$.find(field$ => field$.name$ in {recorder$: true})
    if (!(recorder$ instanceof attr_standard) || !isValidRecorderType$(recorder$.value_type$)) {
        throw new Error(`${type$.name}.recorder$: declare an attr_standard with a concrete document or a nonempty document-only reference union`)
    }
    const recorderType$ = recorder$.value_type$
    if (isSubtype$(recorderType$, md_ref_union)) {
        const dependencies$ = [recorderType$, ...recorderDocumentMembers$(recorderType$)]
        for (const {value$: site$} of type$.sites$) {
            // The admin site includes the entire configuration implicitly.
            if (compactPredefinedRef$(site$.ref_guid_$) === 1) continue
            const missing$ = dependencies$.find(target$ => ![...target$.sites$].some(row$ => sameRef$(row$.value$, site$)))
            if (missing$) throw new Error(`${type$.name}.recorder$: site ${site$.predefined_name$ || site$.ref_guid_$} is missing ${missing$.name}`)
        }
    }
    let resources$ = 0
    for (const field$ of fields$) {
        // order$ is standard on charts of accounts. On a register it can
        // identify an ordinary dimension with its own positive field code.
        const orderField$ = field$.name$ in {order$: 1} && field$.code$ > 0
        if (field$.name$ in standardAttributeIds && !(field$.name$ in {posted$: 1}) && !orderField$) {
            if (!(field$ instanceof attr_standard)) throw new Error(`${type$.name}.${field$.name$}: register standard field requires attr_standard`)
            continue
        }
        if (!isStoredRegisterRole$(field$) || !field$.value_type$ || field$.value_type$ === md_blob || field$.value_type$.prototype instanceof md_blob) {
            throw new Error(`${type$.name}.${field$.name$}: register fields require a non-blob scalar, reference, or scalar/reference union role`)
        }
        const kind$ = field$.info_register_kind$
        if (isSharedScalar$(field$.value_type$) && kind$ !== sys_info_register_field_kind.attribute$)
            throw new Error(`${type$.name}.${field$.name$}: shared scalar register fields must be attributes`)
        if (kind$ !== sys_info_register_field_kind.attribute$ &&
            kind$ !== sys_info_register_field_kind.dimension$ &&
            kind$ !== sys_info_register_field_kind.resource$) {
            throw new Error(`${type$.name}.${field$.name$}: invalid register field kind`)
        }
        if (kind$ === sys_info_register_field_kind.resource$) {
            resources$++
            if ((base$ === md_accumulation_register || base$ === md_turnover_register) &&
                field$.value_type$ !== md_number && !(field$.value_type$.prototype instanceof md_number)) {
                throw new Error(`${type$.name}.${field$.name$}: accumulation resources require a number type`)
            }
            const numberType$ = field$.value_type$ as typeof md_number
            if ((base$ === md_accumulation_register || base$ === md_turnover_register) &&
                (numberType$.mode$ === sys_number_mode.unsigned$ ||
                    (numberType$.min_value$ != null && numberType$.min_value$ >= 0))) {
                throw new Error(`${type$.name}.${field$.name$}: accumulation resources must use a signed number type`)
            }
        }
    }
    if ((base$ === md_accumulation_register || base$ === md_turnover_register) && !resources$) {
        throw new Error(`${type$.name}: accumulation register requires at least one resource`)
    }

    const hasPeriod$ = fields$.some(field$ => field$.name$ in {period$: true})
    if (base$ === md_info_register) {
        const periodicity$ = (type$ as typeof md_info_register).periodicity$
        const valid$ = Object.values(sys_info_register_periodicity.values_$).includes(periodicity$)
        if (!valid$) throw new Error(`${type$.name}: information register periodicity is required`)
        if (periodicity$ === sys_info_register_periodicity.nonperiodic$ && hasPeriod$) {
            throw new Error(`${type$.name}: nonperiodic information register must not declare period$`)
        }
        if (periodicity$ !== sys_info_register_periodicity.nonperiodic$ && !hasPeriod$) {
            throw new Error(`${type$.name}: periodic information register requires period$`)
        }
    } else if (!hasPeriod$) {
        throw new Error(`${type$.name}: accumulation register requires period$`)
    }
}

/** Apply the observed operation-specific default to Date/position inputs. */
export function normalizeRegisterBoundarySqlValues$(
    value$: Date | sys_register_document_position | sys_register_boundary,
    registerType$: Md_root,
    operation$: "balance" | "turnovers" | "slice",
) {
    if (value$ instanceof sys_register_boundary) return registerBoundarySqlValues$(value$, registerType$)
    if (!(value$ instanceof Date) && !(value$ instanceof sys_register_document_position)) {
        throw new Error("Register boundary must be a Date, document position, or typed boundary")
    }
    if (operation$ !== "balance" && operation$ !== "turnovers" && operation$ !== "slice") {
        throw new Error("Unknown register boundary operation")
    }
    const period$ = value$ instanceof Date ? value$ : value$.period$
    const recorder$ = value$ instanceof Date ? null : value$.recorder$
    if (value$ instanceof sys_register_document_position && recorder$ == null) {
        throw new Error("Register document position requires a recorder reference")
    }
    return registerBoundarySqlParts$(period$, recorder$, operation$ !== "balance", registerType$)
}

/** Resolve an explicit typed boundary against the recorder declared by this register. */
export function registerBoundarySqlValues$(boundary$: sys_register_boundary, registerType$: Md_root) {
    if (!(boundary$ instanceof sys_register_boundary)) {
        throw new Error("Register boundary must be a typed sys_register_boundary value")
    }
    const inclusive$ = boundary$.inclusive$
    if (typeof inclusive$ !== "boolean") {
        throw new Error("Register boundary requires a Boolean inclusive$ value")
    }
    return registerBoundarySqlParts$(boundary$.period$, boundary$.recorder$, inclusive$, registerType$)
}

export function registerBoundarySqlParts$(
    period$: Date,
    recorder$: sys_register_boundary["recorder$"],
    inclusive$: boolean,
    registerType$: Md_root,
) {
    const independent$ = registerType$.prototype instanceof md_independent_info_register
    if (independent$ && (!registerType$.fields_$?.period$ || recorder$ != null))
        throw new Error("Independent register slices require calendar periodicity and a time boundary without a recorder")
    if (!independent$ && !isRecorderRegister$(registerType$)) throw new Error("Register boundary requires a concrete recorder register")
    if (!(period$ instanceof Date) || !Number.isFinite(period$.getTime())) {
        throw new Error("Register boundary requires a valid timestamp")
    }
    if (typeof inclusive$ !== "boolean") throw new Error("Register boundary inclusive$ must be Boolean")
    if (recorder$ == null) {
        return {period$: period$.toISOString(), recorder$: null, inclusive$}
    }
    const recorderType$ = registerType$.fields_$?.recorder$?.value_type$
    const member$ = recorderDocumentMembers$(recorderType$).find(type$ => recorder$ instanceof type$)
    if (!member$ || !isRef$(recorder$)) {
        throw new Error("Register boundary recorder does not match the published register document type")
    }
    return {
        period$: period$.toISOString(),
        recorder$: strictPersistentGuidForType$(member$, recorder$.ref_guid_$),
        inclusive$,
    }
}
