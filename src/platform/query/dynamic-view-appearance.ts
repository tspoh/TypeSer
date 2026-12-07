import {cellStyleDeclarations} from "src/platform/styles/cell-style"
import {STORE_PATH} from "src/platform/core/constants"
import {isRef$} from "src/platform/runtime/impl-ref"
import {isEmptyUuidValue$, md_boolean, md_number, md_temporal, md_string, md_persistent, md_union, type Md_root} from "src/platform/metadata/metadata"
import {type Row} from "src/platform/metadata/impl-tree"
import {q_comparison, q_filter_item, q_filter_item_group, q_filter_items_group_type,
    type q_filter, type q_filter$items, type q_appearance} from "src/platform/query/query-metadata"
import {type md_dynamic_view} from "src/platform/query/dynamic-view"
import {projectDynamicViewSettings$, qFieldPathIds$, type DynamicViewEffectiveField$} from "src/platform/query/dynamic-view-settings-context"

type Read$ = (name$: string) => unknown
type Predicate$ = (read$: Read$) => boolean | undefined
export type DynamicViewAppearance$ = {
    dependencies$: readonly DynamicViewEffectiveField$[]
    rules$: readonly {targets$: ReadonlySet<string> | undefined; css$: string; className$?: string; matches$: Predicate$}[]
}

/** Read authored declarations, retaining var(), light-dark(), priorities and browser parsing. */
export function appearanceClassCss$(className$: string, document$: Document): string {
    if (!className$ || /\s/.test(className$)) return ""
    const selector$ = `.${CSS.escape(className$)}`
    const declarations$: string[] = []
    for (const sheet$ of document$.styleSheets) {
        if (sheet$.disabled || sheet$.media.length && sheet$.media.mediaText !== "all") continue
        let rules$: CSSRuleList
        try { rules$ = sheet$.cssRules } catch (error$) {
            if (error$ instanceof DOMException && error$.name === "SecurityError") continue
            throw error$
        }
        for (const rule$ of rules$) {
            // Bundlers may combine independent plain selectors. Contextual selectors stay out of scope.
            if (rule$ instanceof CSSStyleRule && rule$.selectorText.split(",").some(part$ => part$.trim() === selector$))
                declarations$.push(rule$.style.cssText)
        }
    }
    return declarations$.join(";")
}

/** Assign raw strings to individual native CSS properties, never interpolate untrusted declarations. */
export function appearanceColorCss$(appearance$: q_appearance, document$: Document): string | undefined {
    const style$ = document$.createElement("span").style
    for (const row$ of appearance$.items$.iterate(true)) {
        if (!row$.use$) continue
        const name$ = row$.parameter$.name$
        if (name$ !== "background-color" && name$ !== "color") return
        const value$ = row$.value$
        if (typeof value$ !== "string" || !value$.length || value$.length > 256) return
        style$.removeProperty(name$)
        style$.setProperty(name$, value$)
        if (!style$.getPropertyValue(name$)) return
    }
    return style$.cssText
}

function normalized$(value$: unknown): {rank$: number; value$: string | number | boolean} | undefined {
    if (value$ == null) return undefined
    if (typeof value$ === "boolean") return {rank$: 1, value$}
    if (typeof value$ === "number" && Number.isFinite(value$)) return {rank$: 2, value$}
    if (value$ instanceof Date && Number.isFinite(value$.getTime())) return {rank$: 3, value$: value$.getTime()}
    if (typeof value$ === "string") return {rank$: 4, value$: value$.replace(/ +$/, "").toUpperCase()}
    if (isRef$(value$)) return {rank$: 5, value$: value$.ref_guid_$}
    return undefined
}

function likePattern$(pattern$: string): RegExp | undefined {
    let expression$ = "", inClass$ = false, start$ = false, hasMember$ = false
    for (let i$ = 0; i$ < pattern$.length; i$++) {
        let character$ = pattern$[i$], escaped$ = false
        if (character$ === "/") {
            if (++i$ === pattern$.length) return
            character$ = pattern$[i$]; escaped$ = true
        }
        if (inClass$) {
            if (character$ === "]" && !escaped$) {
                if (!hasMember$) return
                inClass$ = false; expression$ += "]"
            } else if (character$ === "^" && start$ && !escaped$) {
                expression$ += "^"; start$ = false
            } else {
                expression$ += ("[]^\\".includes(character$) || escaped$ && character$ === "-" ? "\\" : "") + character$
                start$ = false; hasMember$ = true
            }
        } else if (character$ === "[" && !escaped$) {
            inClass$ = true; start$ = true; hasMember$ = false; expression$ += "["
        } else if (character$ === "%" && !escaped$) expression$ += ".*"
        else if (character$ === "_" && !escaped$) expression$ += "."
        else expression$ += (".^$*+?()[]{}|\\".includes(character$) ? "\\" : "") + character$
    }
    if (inClass$) return
    try { return new RegExp(`^(?:${expression$})$`, "su") } catch { return undefined }
}

function compare$(left$: unknown, right$: unknown, comparison$: string, collator$: Intl.Collator, literal$ = false): boolean | undefined {
    if (literal$ && right$ === null) {
        if (left$ === undefined) return undefined
        if (comparison$ === q_comparison.equal$.ref_guid_$) return left$ === null
        if (comparison$ === q_comparison.not_equal$.ref_guid_$) return left$ !== null
        return undefined
    }
    const lhs$ = normalized$(left$), rhs$ = normalized$(right$)
    if (!lhs$ || !rhs$) return undefined
    if ([q_comparison.contains$.ref_guid_$, q_comparison.not_contains$.ref_guid_$, q_comparison.begins_with$.ref_guid_$, q_comparison.not_begins_with$.ref_guid_$,
        q_comparison.like$.ref_guid_$, q_comparison.not_like$.ref_guid_$].some(value$ => value$ === comparison$)) {
        if (typeof lhs$.value$ !== "string" || lhs$.rank$ !== 4 || rhs$.rank$ !== 4 || typeof rhs$.value$ !== "string") return undefined
        const positive$ = comparison$ === q_comparison.contains$.ref_guid_$ || comparison$ === q_comparison.not_contains$.ref_guid_$
            ? lhs$.value$.includes(rhs$.value$)
            : comparison$ === q_comparison.begins_with$.ref_guid_$ || comparison$ === q_comparison.not_begins_with$.ref_guid_$
                ? lhs$.value$.startsWith(rhs$.value$) : likePattern$(rhs$.value$)?.test(lhs$.value$)
        if (positive$ === undefined) return undefined
        return comparison$ === q_comparison.not_contains$.ref_guid_$ || comparison$ === q_comparison.not_begins_with$.ref_guid_$ || comparison$ === q_comparison.not_like$.ref_guid_$ ? !positive$ : positive$
    }
    const order$ = lhs$.rank$ !== rhs$.rank$ ? Math.sign(lhs$.rank$ - rhs$.rank$)
        : lhs$.value$ === rhs$.value$ ? 0
            : lhs$.rank$ === 4 && typeof lhs$.value$ === "string" && typeof rhs$.value$ === "string"
                ? collator$.compare(lhs$.value$, rhs$.value$) || (lhs$.value$ < rhs$.value$ ? -1 : 1)
                : lhs$.value$ < rhs$.value$ ? -1 : 1
    if (comparison$ === q_comparison.equal$.ref_guid_$) return order$ === 0
    if (comparison$ === q_comparison.not_equal$.ref_guid_$) return order$ !== 0
    if (comparison$ === q_comparison.greater$.ref_guid_$) return order$ > 0
    if (comparison$ === q_comparison.greater_or_equal$.ref_guid_$) return order$ >= 0
    if (comparison$ === q_comparison.less$.ref_guid_$) return order$ < 0
    if (comparison$ === q_comparison.less_or_equal$.ref_guid_$) return order$ <= 0
    return undefined
}

function filled$(value$: unknown, type$?: Md_root): boolean {
    if (typeof value$ === "boolean") return true
    if (typeof value$ === "number") return value$ !== 0
    if (typeof value$ === "string") return !isEmptyUuidValue$(value$, type$) && value$.replace(/^ +| +$/g, "") !== ""
    if (value$ instanceof Date) return value$.getUTCFullYear() !== 1 || value$.getUTCMonth() !== 0 || value$.getUTCDate() !== 1 ||
        value$.getUTCHours() !== 0 || value$.getUTCMinutes() !== 0 || value$.getUTCSeconds() !== 0 || value$.getUTCMilliseconds() !== 0
    if (isRef$(value$)) return !/^00000000-0000-0000-0000-00000000[0-9a-f]{4}$/i.test(value$.ref_guid_$)
    return false
}

function families$(type$: Md_root): readonly number[] {
    if (type$ === md_union || type$.prototype instanceof md_union) return [...new Set((type$ as typeof md_union).types_$.flatMap(families$))]
    return [md_boolean, md_number, md_temporal, md_string, md_persistent].flatMap((base$, index$) =>
        type$ === base$ || type$.prototype instanceof base$ ? [index$ + 1] : [])
}

function filterPredicate$(filter$: q_filter, resolve$: (path$: readonly number[]) => DynamicViewEffectiveField$ | undefined): Predicate$ | undefined {
    let valid$ = true
    const collator$ = new Intl.Collator("en-US", {usage: "sort", sensitivity: "variant"})
    const field$ = (path$: readonly number[]): ((read$: Read$) => unknown) => {
        const resolved$ = resolve$(path$)
        if (!resolved$ || !families$(resolved$.value_type$).length) valid$ = false
        return read$ => resolved$ ? read$(resolved$.name$) : undefined
    }
    const rows$ = (items$: Iterable<Row<q_filter$items>>): Predicate$[] => {
        const result$: Predicate$[] = []
        for (const row$ of items$) {
            const storage$ = (row$ as unknown as {[STORE_PATH]: Record<string, unknown>})[STORE_PATH]
            const active$ = Object.values(storage$).filter(value$ => value$ instanceof q_filter_item || value$ instanceof q_filter_item_group)
            if (active$.length !== 1) { valid$ = false; continue }
            const item$ = active$[0] as q_filter_item | q_filter_item_group
            if (!item$.use$) continue
            if (item$ instanceof q_filter_item_group) {
                const children$ = rows$(row$.children)
                if (![q_filter_items_group_type.and_group$.ref_guid_$, q_filter_items_group_type.or_group$.ref_guid_$, q_filter_items_group_type.not_group$.ref_guid_$].some(type$ => type$ === item$.group_type$.ref_guid_$)) valid$ = false
                if (!children$.length) continue
                result$.push(read$ => {
                    const values$ = children$.map(child$ => child$(read$))
                    const or$ = item$.group_type$.ref_guid_$ === q_filter_items_group_type.or_group$.ref_guid_$
                    const value$ = or$ ? values$.includes(true) ? true : values$.includes(undefined) ? undefined : false
                        : values$.includes(false) ? false : values$.includes(undefined) ? undefined : true
                    return value$ === undefined ? undefined : item$.group_type$.ref_guid_$ === q_filter_items_group_type.not_group$.ref_guid_$ ? !value$ : value$
                })
                continue
            }
            const lhs$ = field$(qFieldPathIds$(item$.left_value$)), comparison$ = item$.comparison_type$.ref_guid_$
            const leftType$ = resolve$(qFieldPathIds$(item$.left_value$))?.value_type$
            const leftFamilies$ = leftType$ ? families$(leftType$) : []
            if (comparison$ === q_comparison.filled$.ref_guid_$ || comparison$ === q_comparison.not_filled$.ref_guid_$) {
                result$.push(read$ => filled$(lhs$(read$), leftType$) === (comparison$ === q_comparison.filled$.ref_guid_$))
                continue
            }
            const text$ = [q_comparison.contains$, q_comparison.not_contains$, q_comparison.begins_with$, q_comparison.not_begins_with$, q_comparison.like$, q_comparison.not_like$].some(type$ => type$.ref_guid_$ === comparison$)
            if (![q_comparison.equal$, q_comparison.not_equal$, q_comparison.less$, q_comparison.less_or_equal$, q_comparison.greater$, q_comparison.greater_or_equal$,
                q_comparison.in_list$, q_comparison.not_in_list$].some(type$ => type$.ref_guid_$ === comparison$) && !text$) { valid$ = false; continue }
            const compatible$ = (rightFamilies$: readonly number[]) => {
                if (!rightFamilies$.some(rank$ => rank$ === 0 || leftFamilies$.includes(rank$)) || text$ &&
                    (leftFamilies$.length !== 1 || leftFamilies$[0] !== 4 || rightFamilies$.length !== 1 || rightFamilies$[0] !== 4)) valid$ = false
            }
            const right$ = item$.right_value$
            const storageRight$ = (right$ as unknown as {[STORE_PATH]: Record<string, unknown>})[STORE_PATH]
            const has$ = (key$: string) => Object.hasOwn(storageRight$, key$)
            // Metadata names participate in property mangling through direct key expressions.
            const fieldKey$ = Object.keys({field$: 1})[0], valueKey$ = Object.keys({value$: 1})[0], valuesKey$ = Object.keys({values$: 1})[0]
            if ([fieldKey$, valueKey$, valuesKey$].filter(has$).length !== 1) { valid$ = false; continue }
            if (comparison$ === q_comparison.in_list$.ref_guid_$ || comparison$ === q_comparison.not_in_list$.ref_guid_$) {
                if (!has$(valuesKey$)) { valid$ = false; continue }
                const values$ = [...right$.values$.iterate()]
                if (values$.length > 256) valid$ = false
                for (const value$ of values$) compatible$([normalized$(value$.value$)?.rank$ ?? 0])
                result$.push(read$ => {
                    const comparisons$ = values$.map(value$ => compare$(lhs$(read$), value$.value$, q_comparison.equal$.ref_guid_$, collator$, true))
                    const value$ = comparisons$.includes(true) ? true : comparisons$.includes(undefined) ? undefined : false
                    return value$ === undefined ? undefined : comparison$ === q_comparison.not_in_list$.ref_guid_$ ? !value$ : value$
                })
            } else {
                if (has$(valuesKey$)) { valid$ = false; continue }
                const rhs$ = has$(fieldKey$) ? field$(qFieldPathIds$(right$.field$)) : () => right$.value$
                const rightType$ = has$(fieldKey$) ? resolve$(qFieldPathIds$(right$.field$))?.value_type$ : undefined
                compatible$(has$(fieldKey$) ? rightType$ ? families$(rightType$) : [] : [normalized$(right$.value$)?.rank$ ?? 0])
                if (!has$(fieldKey$) && (comparison$ === q_comparison.like$.ref_guid_$ || comparison$ === q_comparison.not_like$.ref_guid_$) &&
                    !likePattern$(String(normalized$(right$.value$)?.value$ ?? ""))) valid$ = false
                result$.push(read$ => compare$(lhs$(read$), rhs$(read$), comparison$, collator$, !has$(fieldKey$)))
            }
        }
        return result$
    }
    const predicates$ = rows$(filter$.items$)
    return valid$ ? read$ => {
        const values$ = predicates$.map(predicate$ => predicate$(read$))
        return values$.includes(false) ? false : values$.includes(undefined) ? undefined : true
    } : undefined
}

export function compileDynamicViewAppearance$(view$: md_dynamic_view, document$: Document): DynamicViewAppearance$ {
    const capabilities$ = projectDynamicViewSettings$(view$)
    const dependencies$ = new Map<string, DynamicViewEffectiveField$>()
    const rules$: DynamicViewAppearance$["rules$"][number][] = []
    const cssByClass$ = new Map<string, string>()
    const settings$ = view$.settings$.firstRow
    for (const row$ of settings$?.conditional_appearance$.items$ ?? []) {
        const item$ = row$.item$
        if (!item$.use$) continue
        const format$ = item$.appearance$
        const named$ = format$.named_style$
        const class$ = named$ ? named$.class_name$ : format$.class_name$
        const colorCss$ = appearanceColorCss$(format$, document$)
        if (colorCss$ === undefined) continue
        let css$: string
        try {
            if (class$ && !cssByClass$.has(class$))
                cssByClass$.set(class$, cellStyleDeclarations(appearanceClassCss$(class$, document$)))
            css$ = cellStyleDeclarations([cssByClass$.get(class$), !named$ && format$.css_text$, colorCss$].filter(Boolean).join(";"))
        } catch { continue }
        if (!css$ && !class$) continue
        const ownDependencies$ = new Map<string, DynamicViewEffectiveField$>()
        const resolve$ = (path$: readonly number[]) => {
            const key$ = path$.join("/"), projected$ = capabilities$.projected_field_by_path$.get(key$)
            const available$ = capabilities$.field_by_path$.get(key$)
            if (!projected$ || !available$) return undefined
            const resolved$ = {...projected$, path$, available_field$: available$, title$: available$.title$}
            ownDependencies$.set(key$, resolved$)
            return resolved$
        }
        const fields$ = [...item$.fields$.items$]
        const targets$ = fields$.length ? new Set<string>() : undefined
        let validTargets$ = true
        for (const target$ of fields$) {
            if (!target$.use$) continue
            const path$ = qFieldPathIds$(target$.field$).join("/")
            if (!capabilities$.field_by_path$.has(path$)) validTargets$ = false
            targets$!.add(path$)
        }
        if (!validTargets$ || targets$?.size === 0) continue
        const matches$ = filterPredicate$(item$.filter$, resolve$)
        if (!matches$) continue
        ownDependencies$.forEach((field$, key$) => dependencies$.set(key$, field$))
        rules$.push({targets$, css$, className$: class$ && !colorCss$ && (named$ || !format$.css_text$) ? class$ : undefined, matches$: read$ =>
            [...ownDependencies$.values()].every(field$ => read$(field$.name$) !== undefined) && matches$(read$)})
    }
    return {dependencies$: [...dependencies$.values()], rules$}
}
