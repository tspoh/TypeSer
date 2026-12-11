import {proxyPath$} from "src/platform/core/helpers"
import {isSubtype$} from "src/platform/core/utils"
import type {Row} from "src/platform/metadata/impl-tree"
import {
    attr_collection,
    attr_field,
    attr_ref,
    attr_ref_union,
    attr_scalar_ref_union,
    md_blob,
    md_object,
    md_persistent,
    type Md_root,
} from "src/platform/metadata/metadata"
import {isEmptyRef$, isRef$, type Ref} from "src/platform/runtime/impl-ref"
import {getFormDataByPath} from "src/platform/ui/form/form-data-path"
import {tableCellText$} from "src/platform/ui/tree/table-cell-text"
import type {TreeColumnFieldNode} from "src/platform/ui/tree/tree"

export type InMemoryColumnResolution$ = {
    readonly resolvable$: boolean
    readonly value_type$?: Md_root
    readonly field_name$?: string
}

export function resolveInMemoryColumnAttribute$(
    rowType$: Md_root | undefined,
    path$: readonly string[] | undefined,
): InMemoryColumnResolution$ {
    if (!path$ || path$.length < 2 || !(path$[0] in {row$: 1})) return {resolvable$: false}
    let currentType$ = rowType$
    for (let index$ = 1; index$ < path$.length - 1; index$++) {
        const segment$ = path$[index$]
        if (!currentType$?.fields_$) continue
        const attr$ = Reflect.get(currentType$.fields_$, segment$) as attr_field | undefined
        if (!attr$ || attr$ instanceof attr_ref || attr$ instanceof attr_ref_union ||
            attr$ instanceof attr_scalar_ref_union || attr$ instanceof attr_collection) {
            return {resolvable$: false}
        }
        currentType$ = attr$.value_type$ ?? undefined
    }
    const last$ = path$[path$.length - 1]
    const leaf$ = currentType$?.fields_$ ? Reflect.get(currentType$.fields_$, last$) as attr_field | undefined : undefined
    if (leaf$ instanceof attr_collection || (leaf$?.value_type$ && isSubtype$(leaf$.value_type$, md_blob))) {
        return {resolvable$: false}
    }
    return {
        resolvable$: true,
        value_type$: leaf$?.value_type$ ?? undefined,
        field_name$: leaf$?.name$ ?? last$,
    }
}

export function isInMemoryColumnSortable$<R extends object>(
    column$: TreeColumnFieldNode<R>,
    rowType$: Md_root | undefined,
    lockedCheckBox$: boolean,
): boolean {
    if (lockedCheckBox$) return false
    const path$ = proxyPath$(column$.path$)
    const resolved$ = resolveInMemoryColumnAttribute$(rowType$, path$)
    if (!resolved$.resolvable$) return false
    const restricted$ = (column$.item$ as typeof column$.item$ & {readonly runtime_value_type_$?: Md_root}).runtime_value_type_$ ??
        column$.item$.type_restriction$
    if (restricted$?.code$ && isSubtype$(restricted$, md_blob)) return false
    return true
}

function valueRank$(value$: unknown): number {
    if (value$ === null || value$ === undefined) return 0
    if (typeof value$ === "boolean") return 1
    if (typeof value$ === "number") return Number.isNaN(value$) ? 0 : 2
    if (typeof value$ === "bigint") return 2
    if (value$ instanceof Date) return Number.isNaN(value$.getTime()) ? 0 : 3
    if (typeof value$ === "string") return 4
    if (isRef$(value$)) return 5
    return 6
}

function isEmptyObject$(value$: unknown): boolean {
    return value$ instanceof md_object && value$ === value$.metadata_$.empty_value_$
}

export function compareInMemoryValues$(
    left$: unknown,
    right$: unknown,
    valueType$: Md_root | undefined,
    fieldName$: string | undefined,
    baseCollator$: Intl.Collator,
    exactCollator$: Intl.Collator,
): number {
    const leftRank$ = valueRank$(left$)
    const rightRank$ = valueRank$(right$)
    if (leftRank$ !== rightRank$) return leftRank$ - rightRank$
    if (leftRank$ === 0) return 0
    if (leftRank$ === 1) return Number(left$) - Number(right$)
    if (leftRank$ === 2) {
        const a$ = left$ as number | bigint
        const b$ = right$ as number | bigint
        return a$ < b$ ? -1 : a$ > b$ ? 1 : 0
    }
    if (leftRank$ === 3) return (left$ as Date).getTime() - (right$ as Date).getTime()
    if (leftRank$ === 4) {
        return baseCollator$.compare(left$ as string, right$ as string) ||
            exactCollator$.compare(left$ as string, right$ as string)
    }
    if (leftRank$ === 5) {
        const leftRef$ = left$ as Ref<md_persistent>
        const rightRef$ = right$ as Ref<md_persistent>
        const leftEmpty$ = isEmptyRef$(leftRef$)
        const rightEmpty$ = isEmptyRef$(rightRef$)
        if (leftEmpty$ !== rightEmpty$) return leftEmpty$ ? -1 : 1
        if (leftEmpty$) return 0
        const leftText$ = tableCellText$(leftRef$, valueType$, fieldName$)
        const rightText$ = tableCellText$(rightRef$, valueType$, fieldName$)
        return baseCollator$.compare(leftText$, rightText$) ||
            exactCollator$.compare(leftText$, rightText$) ||
            exactCollator$.compare(leftRef$.metadata_$.name$, rightRef$.metadata_$.name$) ||
            exactCollator$.compare(leftRef$.ref_guid_$, rightRef$.ref_guid_$)
    }
    const leftEmpty$ = isEmptyObject$(left$)
    const rightEmpty$ = isEmptyObject$(right$)
    if (leftEmpty$ !== rightEmpty$) return leftEmpty$ ? -1 : 1
    const leftText$ = tableCellText$(left$, valueType$, fieldName$)
    const rightText$ = tableCellText$(right$, valueType$, fieldName$)
    return baseCollator$.compare(leftText$, rightText$) || exactCollator$.compare(leftText$, rightText$)
}

export function createInMemoryRowComparator$<R extends object>(
    form$: unknown,
    column$: TreeColumnFieldNode<R> | undefined,
    rowType$: Md_root | undefined,
    direction$: "asc" | "desc",
): (leftRow$: Row<R>, rightRow$: Row<R>) => number {
    const baseCollator$ = new Intl.Collator(undefined, {sensitivity: "base"})
    const exactCollator$ = new Intl.Collator()
    const path$ = column$ ? proxyPath$(column$.path$) : undefined
    const resolved$ = resolveInMemoryColumnAttribute$(rowType$, path$)
    const item$ = column$?.item$ as (TreeColumnFieldNode<R>["item$"] & {readonly runtime_value_type_$?: Md_root}) | undefined
    const restricted$ = item$?.runtime_value_type_$ || item$?.type_restriction$
    const valueType$ = (restricted$?.code$ ? restricted$ : undefined) ??
        resolved$.value_type$ ?? column$?.row_attribute_$?.value_type$ ?? item$?.attributes$?.data_path$?.value_type$
    const fieldName$ = resolved$.field_name$ ?? item$?.attributes$?.data_path$?.name$ ?? path$?.at(-1)
    return (leftRow$: Row<R>, rightRow$: Row<R>) => {
        const left$ = path$ ? getFormDataByPath(form$, path$, leftRow$) : String(leftRow$)
        const right$ = path$ ? getFormDataByPath(form$, path$, rightRow$) : String(rightRow$)
        const diff$ = compareInMemoryValues$(left$, right$, valueType$, fieldName$, baseCollator$, exactCollator$)
        if (diff$ === 0) return 0
        return direction$ === "desc" ? -diff$ : diff$
    }
}
