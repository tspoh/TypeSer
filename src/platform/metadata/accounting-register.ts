import {standardAttributeIds, STORE_PATH} from "src/platform/core/constants"
import {compactPredefinedRef$} from "src/platform/core/guid"
import {valuesIncludingInherited} from "src/platform/core/helpers"
import {keyNames$} from "src/platform/core/key-names"
import {isSubtype$} from "src/platform/core/utils"
import {isCharacteristicTypeField$} from "src/platform/metadata/impl-attr"
import {
    attr_ref, attr_ref_union, attr_register_resource, attr_scalar, attr_scalar_ref_union,
    attr_standard, attr_table, md_accounting_register, md_boolean, md_chart_of_accounts, md_characteristic_type_plan,
    md_memory_object, md_number, md_ref_union, md_scalar_ref_union, md_string, sys_account_type, sys_accounting_record_type,
    sys_bool, sys_integer, sys_number_mode, type attr_field, type Md_root, type AccountingRegisterBinding$,
    type AccountingRegisterDimensionBinding$, type AccountingSiteLayout$, type MetadataScope$, sys_timestamp,
} from "src/platform/metadata/metadata"
import {isValidRecorderType$, recorderDocumentMembers$} from "src/platform/metadata/recorder-type"
import {isRef$, refTarget$, sameRef$} from "src/platform/runtime/impl-ref"

export function isChartOfAccounts$(type$: Md_root): type$ is typeof md_chart_of_accounts {
    return Object.getPrototypeOf(type$) === md_chart_of_accounts
}

export function isAccountingRegister$(type$: Md_root): type$ is typeof md_accounting_register {
    return Object.getPrototypeOf(type$) === md_accounting_register
}

/** Match an account code against a chart of accounts code mask (`@` = alphanumeric, `#` = digit). */
export function accountingCodeMatchesMask$(code$: string, mask$: string): boolean {
    if (!mask$) return true
    if (!code$ || code$.length > mask$.length) return false
    for (let i$ = 0; i$ < code$.length; i$++) {
        const ch$ = code$[i$]
        const m$ = mask$[i$]
        if (m$ === "@") {
            if (!/^[\p{L}\p{N}]$/u.test(ch$)) return false
        } else if (m$ === "#") {
            if (!/^[0-9]$/.test(ch$)) return false
        } else if (ch$ !== m$) {
            return false
        }
    }
    // Allow shorter prefix codes (e.g. "41" under "@@.@@.@@") provided they do not end on a literal separator.
    if (code$.length < mask$.length) {
        const lastMask$ = mask$[code$.length - 1]
        if (lastMask$ !== "@" && lastMask$ !== "#") return false
    }
    return true
}

function isBooleanField$(field$: attr_field | undefined): boolean {
    return !!field$ && !!field$.value_type$ &&
        (field$.value_type$ === md_boolean || field$.value_type$.prototype instanceof md_boolean)
}

export function validateChartOfAccounts$(type$: Md_root, fields$ = valuesIncludingInherited(type$.fields_$ ?? {}), scope$: MetadataScope$ = "configuration"): void {
    if (!isChartOfAccounts$(type$)) return
    const coa$ = type$ as typeof md_chart_of_accounts
    if (scope$ === "site") {
        if (coa$.accounting_flags_$ !== undefined || coa$.ext_dimension_accounting_flags_$ !== undefined)
            throw new Error(`${type$.name}: unexpected accounting flags at site`)
        if (coa$.reference_only_$) {
            if (Object.keys(coa$.fields_$).length || Object.keys(coa$.values_$).length)
                throw new Error(`${type$.name}: expected a reference-only account type`)
            return
        }
    }
    const byName$ = new Map(fields$.map(field$ => [field$.name$, field$]))

    for (const required$ of [keyNames$.ref$, keyNames$.code$, keyNames$.description$, keyNames$.account_type$, keyNames$.off_balance$]) {
        const field$ = byName$.get(required$)
        if (!field$ || !(field$ instanceof attr_standard)) {
            throw new Error(`${type$.name}.${required$}: Chart of Accounts requires attr_standard`)
        }
    }
    if (byName$.get(keyNames$.account_type$)?.value_type$ !== sys_account_type) {
        throw new Error(`${type$.name}.account_type$: must use sys_account_type`)
    }
    if (!isBooleanField$(byName$.get(keyNames$.off_balance$))) {
        throw new Error(`${type$.name}.off_balance$: must use a boolean type`)
    }
    const order$ = byName$.get(keyNames$.order$)
    if (order$ && (!(order$ instanceof attr_standard) || order$.value_type$ !== md_string && !(order$.value_type$?.prototype instanceof md_string))) {
        throw new Error(`${type$.name}.order$: must be an attr_standard string field`)
    }

    const maxExt$ = Number(coa$.max_ext_dimension_count$ ?? 0)
    if (!Number.isInteger(maxExt$) || maxExt$ < 0 || maxExt$ > 2_147_483_647) {
        throw new Error(`${type$.name}.max_ext_dimension_count$: must be a nonnegative integer`)
    }

    const accountingFlags$ = coa$.accounting_flags_$?.() ?? []
    for (const flag$ of accountingFlags$) {
        if (!fields$.includes(flag$) || !isBooleanField$(flag$)) {
            throw new Error(`${type$.name}: accounting flag ${flag$.name$} must be a boolean field on the Chart of Accounts`)
        }
    }

    const plan$ = coa$.ext_dimension_types_plan$
    if (new Set(accountingFlags$).size !== accountingFlags$.length)
        throw new Error(`${type$.name}: duplicate accounting flag`)
    const extDimTable$ = byName$.get(keyNames$.ext_dimension_types$)
    const extFlags$ = coa$.ext_dimension_accounting_flags_$?.() ?? []
    if (new Set(extFlags$).size !== extFlags$.length)
        throw new Error(`${type$.name}: duplicate extra dimension accounting flag`)
    if (maxExt$ > 0 || extDimTable$) {
        if (maxExt$ > 0 && !plan$ || plan$ && Object.getPrototypeOf(plan$) !== md_characteristic_type_plan) {
            throw new Error(`${type$.name}.ext_dimension_types_plan$: required when max_ext_dimension_count$ > 0`)
        }
        if (!(extDimTable$ instanceof attr_table) || !extDimTable$.value_type$ ||
            Object.getPrototypeOf(extDimTable$.value_type$) !== md_memory_object) {
            throw new Error(`${type$.name}.ext_dimension_types$: must be an attr_table referencing an md_memory_object row type`)
        }
        const rowFields$ = valuesIncludingInherited(extDimTable$.value_type$.fields_$ ?? {})
        const kindField$ = rowFields$.find(f$ => f$.name$ === keyNames$.ext_dimension_type$)
        const toField$ = rowFields$.find(f$ => f$.name$ === keyNames$.turnovers_only$)
        if (plan$ && (!(kindField$ instanceof attr_ref) || kindField$.value_type$ !== plan$)) {
            throw new Error(`${type$.name}.ext_dimension_types$: row must declare ext_dimension_type$ referencing ${plan$.name}`)
        }
        const predefined$ = rowFields$.find(f$ => f$.name$ === keyNames$.predefined$)
        if (!(predefined$ instanceof attr_scalar) || !isBooleanField$(predefined$))
            throw new Error(`${type$.name}.ext_dimension_types$: row must declare boolean predefined$`)
        if (!(toField$ instanceof attr_scalar) || !isBooleanField$(toField$)) {
            throw new Error(`${type$.name}.ext_dimension_types$: row must declare boolean turnovers_only$`)
        }
        for (const extFlag$ of extFlags$) {
            if (extFlag$ === predefined$ || extFlag$ === toField$ || !rowFields$.includes(extFlag$) || !isBooleanField$(extFlag$)) {
                throw new Error(`${type$.name}: ext-dimension accounting flag ${extFlag$.name$} must be a boolean field on ext_dimension_types$ row`)
            }
        }
    } else if (extFlags$.length) {
        throw new Error(`${type$.name}: ext_dimension_accounting_flags_$ requires an ext_dimension_types$ row type`)
    }

    if (scope$ === "site") return
    const mask$ = coa$.code_mask$ ?? ""
    // A production runtime materializes only reference identities. Validate the authored
    // values there, and the current editable objects in the configurator.
    const accounts$ = __IS_DEV__ ? type$.values_$ : type$.spec_$.values$?.()
    for (const [name$, value$] of Object.entries(accounts$ ?? {})) {
        if (type$.values_$[name$ as keyof typeof type$.values_$] === type$.empty_value_$) continue
        const target$ = isRef$(value$) ? refTarget$(value$) : value$
        const rec$ = (((target$ as unknown as Record<symbol, Record<string, unknown>>)?.[STORE_PATH]) ?? target$) as Record<string, unknown>
        const code$ = String(rec$.code$ ?? "")
        if (mask$ && !Boolean(rec$.off_balance$) && !accountingCodeMatchesMask$(code$, mask$)) {
            throw new Error(`${type$.name}.${name$}: code ${JSON.stringify(code$)} does not match CodeMask ${JSON.stringify(mask$)}`)
        }
        const extRows$ = rec$.ext_dimension_types$ as Iterable<Record<string, unknown>> | undefined
        if (extRows$) {
            const seenKinds$ = new Set<unknown>()
            let count$ = 0
            for (const rawRow$ of extRows$) {
                const row$ = (((rawRow$ as unknown as Record<symbol, Record<string, unknown>>)?.[STORE_PATH]) ?? rawRow$) as Record<string, unknown>
                count$++
                if (count$ > maxExt$) {
                    throw new Error(`${type$.name}.${name$}: ext_dimension_types$ exceeds max_ext_dimension_count$ (${maxExt$})`)
                }
                const kind$ = row$.ext_dimension_type$
                if (!kind$) throw new Error(`${type$.name}.${name$}: ext_dimension_type$ cannot be empty`)
                for (const prev$ of seenKinds$) {
                    if (prev$ === kind$ || isRef$(prev$) && isRef$(kind$) && sameRef$(prev$, kind$)) {
                        throw new Error(`${type$.name}.${name$}: duplicate ext_dimension_type$ in predefined account`)
                    }
                }
                seenKinds$.add(kind$)
            }
        }
    }
}

export function accountingRegisterBinding$(type$: Md_root): AccountingRegisterBinding$ {
    const reg$ = type$ as typeof md_accounting_register
    const binding$ = reg$.accounting_binding_$?.()
    if (!binding$) {
        throw new Error(`${type$.name}: accounting_binding_$() is required on md_accounting_register`)
    }
    return binding$
}

/** Expose only the codes needed to group visible fields on a site. */
export function accountingSiteLayout$(type$: Md_root): AccountingSiteLayout$ {
    const binding$ = accountingRegisterBinding$(type$)
    const pair$ = ({field$, dr$, cr$}: AccountingRegisterDimensionBinding$) =>
        field$ ? [field$.code$] : [dr$!.code$, cr$!.code$]
    return {
        dimensions$: binding$.dimensions$.map(pair$),
        resources$: binding$.resources$.map(pair$),
        slots$: [...binding$.ext_dimensions$ ?? [], ...binding$.ext_dimensions_dr$ ?? [], ...binding$.ext_dimensions_cr$ ?? []]
            .map(({kind$, value$}) => [kind$.code$, value$.code$] as const),
    }
}

function projectedFields$(reg$: typeof md_accounting_register, fields$: readonly attr_field[]): AccountingRegisterBinding$ {
    if (reg$.accounting_binding_$ !== undefined) throw new Error(`${reg$.name}: unexpected server binding at site`)
    const layout$ = reg$.accounting_layout_$
    if (!layout$ || !Array.isArray(layout$.dimensions$) || !Array.isArray(layout$.resources$) || !Array.isArray(layout$.slots$))
        throw new Error(`${reg$.name}: missing accounting site layout`)
    const byCode$ = new Map<number, attr_field>()
    for (const field$ of fields$) {
        if (field$ instanceof attr_standard) continue
        if (!Number.isInteger(field$.code$) || field$.code$ <= 0 || byCode$.has(field$.code$))
            throw new Error(`${reg$.name}.${field$.name$}: invalid or duplicate site field code`)
        byCode$.set(field$.code$, field$)
    }
    const get$ = (id$: number) => {
        const field$ = byCode$.get(id$)
        if (!field$) throw new Error(`${reg$.name}: missing site field ${id$}`)
        return field$
    }
    const group$ = (codes$: readonly number[]): AccountingRegisterDimensionBinding$ => {
        if (!Array.isArray(codes$) || codes$.length !== 1 && (!reg$.correspondence$ || codes$.length !== 2))
            throw new Error(`${reg$.name}: invalid accounting group`)
        const field$ = get$(codes$[0])
        const name$ = field$.name$
        return codes$.length === 1 ? {name$, balance$: true, field$} :
            {name$, balance$: false, dr$: field$, cr$: get$(codes$[1])}
    }
    const count$ = reg$.chart_of_accounts$.max_ext_dimension_count$
    if (layout$.slots$.length !== count$ * (reg$.correspondence$ ? 2 : 1))
        throw new Error(`${reg$.name}: wrong number of subconto slots`)
    const slots$ = layout$.slots$.map(pair$ => {
        if (!Array.isArray(pair$) || pair$.length !== 2) throw new Error(`${reg$.name}: invalid subconto slot`)
        return {kind$: get$(pair$[0]), value$: get$(pair$[1])}
    })
    return {
        dimensions$: layout$.dimensions$.map(group$),
        resources$: layout$.resources$.map(group$),
        ...reg$.correspondence$ ? {ext_dimensions_dr$: slots$.slice(0, count$), ext_dimensions_cr$: slots$.slice(count$)}
            : {ext_dimensions$: slots$},
    }
}

// The storage model uses one column per scalar family, the reference value and, for
// multiple reference types, its type code. Mixed values also have a discriminator.
// A recorder union is represented by the two parts of a reference alone.
function accountingFieldWidth$(field$: attr_field) {
    const type$ = field$.value_type$
    if (!type$ || !(isSubtype$(type$, md_ref_union) || isSubtype$(type$, md_scalar_ref_union))) return 1
    const union$ = type$ as typeof md_scalar_ref_union
    const refs$ = union$.types_refs_$.length
    const scalars$ = [union$.type_boolean_$, union$.type_number_$, union$.type_string_$, union$.type_temporal_$].filter(Boolean).length
    if (scalars$ + refs$ < 2) return 1
    return scalars$ + Math.min(refs$, 2) + (field$.name$ === keyNames$.recorder$ ? 0 : 1)
}

function checkAccountingWidth$(reg$: typeof md_accounting_register, fields$: readonly attr_field[], binding$: AccountingRegisterBinding$) {
    // On wide analytic keys the reference register adds one ED hash per side.
    const slots$ = binding$.ext_dimensions_dr$ ?? binding$.ext_dimensions$ ?? []
    const keyWidth$ = 2 + Number(reg$.enable_totals_splitting$) +
        binding$.dimensions$.reduce((sum$, dim$) => sum$ + accountingFieldWidth$((dim$.field$ ?? dim$.dr$)!), 0) +
        slots$.reduce((sum$, slot$) => sum$ + accountingFieldWidth$(slot$.value$), 0)
    const extra$ = slots$.length && keyWidth$ > 32 ? (reg$.correspondence$ ? 2 : 1) : 0
    const width$ = fields$.reduce((n$, field$) => n$ + accountingFieldWidth$(field$), extra$)
    if (width$ > 1600)
        throw new Error(`${reg$.name}: this configuration requires ${width$} physical columns, exceeding the PostgreSQL limit of 1600`)
}

export function validateAccountingRegister$(type$: Md_root, fields$ = valuesIncludingInherited(type$.fields_$ ?? {}), scope$: MetadataScope$ = "configuration"): void {
    if (!isAccountingRegister$(type$)) return
    const reg$ = type$ as typeof md_accounting_register
    const byName$ = new Map(fields$.map(field$ => [field$.name$, field$]))
    const coa$ = reg$.chart_of_accounts$
    if (!coa$ || !isChartOfAccounts$(coa$) || coa$.reference_only_$) {
        throw new Error(`${type$.name}.chart_of_accounts$: must reference a concrete md_chart_of_accounts`)
    }
    const corr$ = Boolean(reg$.correspondence$)
    const padjLen$ = Number(reg$.period_adjustment_length$ ?? 0)
    if (!Number.isInteger(padjLen$) || padjLen$ < 0 || padjLen$ > 3) {
        throw new Error(`${type$.name}.period_adjustment_length$: must be an integer in 0..3`)
    }

    const recorder$ = byName$.get(keyNames$.recorder$)
    if (!(recorder$ instanceof attr_standard) || !isValidRecorderType$(recorder$.value_type$)) {
        throw new Error(`${type$.name}.recorder$: declare an attr_standard with a concrete document or document-only reference union`)
    }
    const recorderType$ = recorder$.value_type$
    if (isSubtype$(recorderType$, md_ref_union)) {
        const dependencies$ = [recorderType$, ...recorderDocumentMembers$(recorderType$)]
        for (const {value$: site$} of reg$.sites$) {
            if (compactPredefinedRef$(site$.ref_guid_$) === 1) continue
            const missing$ = dependencies$.find(target$ => ![...target$.sites$].some(row$ => sameRef$(row$.value$, site$)))
            if (missing$) throw new Error(`${type$.name}.recorder$: site ${site$.predefined_name$ || site$.ref_guid_$} is missing ${missing$.name}`)
        }
    }

    for (const req$ of [keyNames$.period$, keyNames$.recorder$, keyNames$.rn$, keyNames$.active$]) {
        if (!(byName$.get(req$) instanceof attr_standard)) {
            throw new Error(`${type$.name}.${req$}: accounting register requires attr_standard`)
        }
    }
    if (byName$.get(keyNames$.period$)?.value_type$ !== sys_timestamp ||
        byName$.get(keyNames$.rn$)?.value_type$ !== sys_integer || byName$.get(keyNames$.active$)?.value_type$ !== sys_bool)
        throw new Error(`${type$.name}: invalid period$, rn$ or active$ type`)
    const forbidden$ = corr$ ? [keyNames$.account$, keyNames$.record_type$] : [keyNames$.account_dr$, keyNames$.account_cr$]
    if (!padjLen$) forbidden$.push(keyNames$.period_adjustment$)
    for (const name$ of forbidden$) if (byName$.has(name$))
        throw new Error(`${type$.name}.${name$}: unexpected field for this accounting register`)
    if (padjLen$ > 0) {
        const padj$ = byName$.get(keyNames$.period_adjustment$)
        if (!(padj$ instanceof attr_standard) || padj$.value_type$ !== sys_integer) {
            throw new Error(`${type$.name}.period_adjustment$: required with sys_integer when period_adjustment_length$ > 0`)
        }
    }
    if (corr$) {
        for (const accSide$ of [keyNames$.account_dr$, keyNames$.account_cr$]) {
            const f$ = byName$.get(accSide$)
            if (!(f$ instanceof attr_standard) || f$.value_type$ !== coa$) {
                throw new Error(`${type$.name}.${accSide$}: required attr_standard referencing ${coa$.name}`)
            }
        }
    } else {
        const acc$ = byName$.get(keyNames$.account$)
        const recType$ = byName$.get(keyNames$.record_type$)
        if (!(acc$ instanceof attr_standard) || acc$.value_type$ !== coa$) {
            throw new Error(`${type$.name}.account$: required attr_standard referencing ${coa$.name}`)
        }
        if (!(recType$ instanceof attr_standard) || recType$.value_type$ !== sys_accounting_record_type) {
            throw new Error(`${type$.name}.record_type$: required attr_standard with sys_accounting_record_type`)
        }
    }

    const binding$ = scope$ === "site" ? projectedFields$(reg$, fields$) : accountingRegisterBinding$(type$)
    if (!Array.isArray(binding$.dimensions$) || !Array.isArray(binding$.resources$))
        throw new Error(`${type$.name}: invalid accounting_binding_$ dimensions or resources`)
    if (!binding$.resources$.length) {
        throw new Error(`${type$.name}: accounting register requires at least one resource`)
    }
    const coaFields$ = valuesIncludingInherited(coa$.fields_$ ?? {})
    const coaAccFlags$ = new Set(coa$.accounting_flags_$?.() ?? [])
    const coaExtFlags$ = new Set(coa$.ext_dimension_accounting_flags_$?.() ?? [])
    const maxExt$ = Number(coa$.max_ext_dimension_count$ ?? 0)
    const plan$ = coa$.ext_dimension_types_plan$
    const planTypeField$ = plan$?.fields_$?.type$
    const planUnion$ = planTypeField$ && isCharacteristicTypeField$(planTypeField$) ? planTypeField$.value_type$ : undefined

    const usedFields$ = new Set<attr_field>()
    const claimField$ = (field$: attr_field | undefined, label$: string) => {
        if (!field$ || !fields$.includes(field$)) {
            throw new Error(`${type$.name}: ${label$} must be a field declared on ${type$.name}`)
        }
        if (usedFields$.has(field$)) {
            throw new Error(`${type$.name}: field ${field$.name$} is bound more than once in accounting_binding_$`)
        }
        usedFields$.add(field$)
        return field$
    }

    const usedNames$ = new Set(Object.keys(standardAttributeIds))
    for (const item$ of [...binding$.dimensions$, ...binding$.resources$]) {
        const single$ = !corr$ || item$.balance$
        if (typeof item$.balance$ !== "boolean" || (single$ ? item$.dr$ !== undefined || item$.cr$ !== undefined : item$.field$ !== undefined))
            throw new Error(`${type$.name}.${item$.name$}: unexpected accounting side`)
        if (Object.hasOwn(item$, keyNames$.accounting_flag$) && !item$.accounting_flag$ ||
            keyNames$.ext_dimension_accounting_flag$ in item$ && !item$.ext_dimension_accounting_flag$)
            throw new Error(`${type$.name}.${item$.name$}: unresolved accounting flag`)
    }
    for (const dim$ of binding$.dimensions$) {
        if (dim$.deny_incomplete_values$ !== undefined && typeof dim$.deny_incomplete_values$ !== "boolean")
            throw new Error(`${type$.name}.${dim$.name$}: deny_incomplete_values$ must be boolean`)
        if (!dim$.name$ || (scope$ !== "site" && !/^[a-z][a-z0-9_]*\$$/.test(dim$.name$)) || usedNames$.has(dim$.name$)) {
            throw new Error(`${type$.name}: invalid, duplicate, or empty dimension name ${dim$.name$}`)
        }
        usedNames$.add(dim$.name$)
        for (const field$ of [dim$.field$, dim$.dr$, dim$.cr$]) {
            if (field$ && !(field$ instanceof attr_ref || field$ instanceof attr_ref_union ||
                field$ instanceof attr_scalar || field$ instanceof attr_scalar_ref_union))
                throw new Error(`${type$.name}.${field$.name$}: invalid dimension field`)
        }
        if (dim$.accounting_flag$ && (!coaAccFlags$.has(dim$.accounting_flag$) || !coaFields$.includes(dim$.accounting_flag$))) {
            throw new Error(`${type$.name}: dimension ${dim$.name$} accounting_flag$ is not declared on ${coa$.name}`)
        }
        if (corr$ && dim$.balance$ && dim$.accounting_flag$) {
            throw new Error(`${type$.name}: balance dimension ${dim$.name$} cannot use accounting_flag$ when correspondence$ is enabled`)
        }
        if (!corr$ || dim$.balance$) {
            claimField$(dim$.field$, `dimension ${dim$.name$}.field$`)
        } else {
            const dr$ = claimField$(dim$.dr$, `non-balance dimension ${dim$.name$}.dr$`)
            const cr$ = claimField$(dim$.cr$, `non-balance dimension ${dim$.name$}.cr$`)
            if (dr$.value_type$ !== cr$.value_type$) {
                throw new Error(`${type$.name}: dimension ${dim$.name$} dr$ and cr$ must share the same value_type$`)
            }
        }
    }

    for (const res$ of binding$.resources$) {
        if (keyNames$.deny_incomplete_values$ in res$)
            throw new Error(`${type$.name}.${res$.name$}: deny_incomplete_values$ is available only for dimensions`)
        if (!res$.name$ || (scope$ !== "site" && !/^[a-z][a-z0-9_]*\$$/.test(res$.name$)) || usedNames$.has(res$.name$)) {
            throw new Error(`${type$.name}: invalid, duplicate, or empty resource name ${res$.name$}`)
        }
        usedNames$.add(res$.name$)
        if (res$.accounting_flag$ && !coaAccFlags$.has(res$.accounting_flag$)) {
            throw new Error(`${type$.name}: resource ${res$.name$} accounting_flag$ is not declared on ${coa$.name}`)
        }
        if (corr$ && res$.balance$ && res$.accounting_flag$) {
            throw new Error(`${type$.name}: balance resource ${res$.name$} cannot use accounting_flag$ when correspondence$ is enabled`)
        }
        if (res$.ext_dimension_accounting_flag$ && !coaExtFlags$.has(res$.ext_dimension_accounting_flag$)) {
            throw new Error(`${type$.name}: resource ${res$.name$} ext_dimension_accounting_flag$ is not declared on ${coa$.name}`)
        }
        const checkNum$ = (f$: attr_field) => {
            const vt$ = f$.value_type$
            if (!(f$ instanceof attr_register_resource) || !vt$ || (vt$ !== md_number && !(vt$.prototype instanceof md_number))) {
                throw new Error(`${type$.name}.${f$.name$}: accounting resource must use a number type`)
            }
            const num$ = vt$ as typeof md_number
            if (num$.mode$ === sys_number_mode.unsigned$ || (num$.min_value$ != null && num$.min_value$ >= 0)) {
                throw new Error(`${type$.name}.${f$.name$}: accounting resource must use a signed number type`)
            }
        }
        if (!corr$ || res$.balance$) {
            checkNum$(claimField$(res$.field$, `resource ${res$.name$}.field$`))
        } else {
            const dr$ = claimField$(res$.dr$, `non-balance resource ${res$.name$}.dr$`)
            const cr$ = claimField$(res$.cr$, `non-balance resource ${res$.name$}.cr$`)
            checkNum$(dr$)
            checkNum$(cr$)
            if (dr$.value_type$ !== cr$.value_type$) {
                throw new Error(`${type$.name}: resource ${res$.name$} dr$ and cr$ must share the same value_type$`)
            }
        }
    }

    const checkSlots$ = (slots$: readonly {kind$: attr_field, value$: attr_field}[] | undefined, label$: string) => {
        if ((slots$?.length ?? 0) !== maxExt$) {
            throw new Error(`${type$.name}: ${label$} must declare exactly ${maxExt$} subconto kind/value pairs`)
        }
        for (let i$ = 0; i$ < (slots$?.length ?? 0); i$++) {
            const slot$ = slots$![i$]
            const k$ = claimField$(slot$.kind$, `${label$}[${i$}].kind$`)
            const v$ = claimField$(slot$.value$, `${label$}[${i$}].value$`)
            if (!(k$ instanceof attr_ref) || !plan$ || k$.value_type$ !== plan$) {
                throw new Error(`${type$.name}.${k$.name$}: ext dimension kind must reference ${plan$?.name}`)
            }
            if (!(v$ instanceof attr_scalar_ref_union) || !planUnion$ || v$.value_type$ !== planUnion$) {
                throw new Error(`${type$.name}.${v$.name$}: ext dimension value must use ${planUnion$?.name}`)
            }
        }
    }
    if (corr$) {
        if (binding$.ext_dimensions$ !== undefined) throw new Error(`${type$.name}: unexpected ext_dimensions$`)
        checkSlots$(binding$.ext_dimensions_dr$, "ext_dimensions_dr$")
        checkSlots$(binding$.ext_dimensions_cr$, "ext_dimensions_cr$")
    } else {
        if (binding$.ext_dimensions_dr$ !== undefined || binding$.ext_dimensions_cr$ !== undefined)
            throw new Error(`${type$.name}: unexpected debit or credit slots`)
        checkSlots$(binding$.ext_dimensions$, "ext_dimensions$")
    }
    for (const field$ of fields$) {
        if (field$ instanceof attr_register_resource && !usedFields$.has(field$))
            throw new Error(`${type$.name}.${field$.name$}: unbound accounting resource`)
        if (!(field$ instanceof attr_standard) && Object.hasOwn(standardAttributeIds, field$.name$))
            throw new Error(`${type$.name}.${field$.name$}: name reserved for a standard field`)
    }

    checkAccountingWidth$(reg$, fields$, binding$)
}
