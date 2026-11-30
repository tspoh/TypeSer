import {standardAttributeIds} from "src/platform/core/constants";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {
    attr_ref, attr_ref_union, attr_scalar, attr_scalar_ref_union, attr_standard,
    md_accumulation_register, md_blob, md_document, md_info_register, md_independent_info_register, md_number, md_turnover_register,
    isSharedScalar$, sys_register_boundary, sys_register_document_position,
    sys_info_register_field_kind, sys_info_register_periodicity, sys_number_mode,
    type attr_field, type Md_persistent, type Md_root,
} from "src/platform/metadata/metadata";
import {isRef$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref";

function isRecorderRegister$(type$: Md_root): boolean {
    const base$ = Object.getPrototypeOf(type$)
    return base$ === md_info_register || base$ === md_accumulation_register || base$ === md_turnover_register
}

function isStoredRegisterRole$(field$: attr_field): boolean {
    return field$ instanceof attr_scalar || field$ instanceof attr_ref ||
        field$ instanceof attr_ref_union || field$ instanceof attr_scalar_ref_union
}

export function validateRecorderRegister$(type$: Md_root, fields$ = valuesIncludingInherited(type$.fields_$ ?? {})): void {
    if (!isRecorderRegister$(type$)) return
    const base$ = Object.getPrototypeOf(type$)
    let resources$ = 0
    for (const field$ of fields$) {
        if (field$.name$ in standardAttributeIds && !(field$.name$ in {posted$: 1})) {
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

function registerBoundarySqlParts$(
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
    if (!recorderType$ || recorderType$ === md_document ||
        !(recorderType$.prototype instanceof md_document) || !isRef$(recorder$) ||
        !(recorder$ instanceof recorderType$)) {
        throw new Error("Register boundary recorder does not match the published register document type")
    }
    return {
        period$: period$.toISOString(),
        recorder$: strictPersistentGuidForType$(recorderType$ as Md_persistent, recorder$.ref_guid_$),
        inclusive$,
    }
}
