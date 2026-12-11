import type {UiTreeInteraction$, UiTreeRowTarget$, UiTreePressTarget$, UiTreeCellTarget$, UiTreeColumn$} from "src/platform/ui/contracts/ui-interaction"
import {uiElementAccessible$,uiElementVisibleRect$} from "src/platform/ui/contracts/ui-interaction"
import {awaitUiInteraction$} from "src/platform/ui/common/scalar-input-interaction"
import {nextUiLayout$} from "src/platform/ui/contracts/ui-tabs-interaction"
import {registerNativeUiTarget$} from "src/platform/runtime/ui-intent"

export function createTreeInteraction$<Row$ extends object>(source$: {
    allowed_$(): boolean
    generation_$(): unknown
    contains_$(row$: Row$): boolean
    enter_$(current$: () => boolean): Promise<boolean>
    activate_$(row$: Row$, current$: () => boolean): boolean | Promise<boolean>
    edit_$(row$: Row$, column$: UiTreeColumn$, current$: () => boolean): boolean | Promise<boolean>
    expandable_$(row$: Row$): boolean
    expanded_$(row$: Row$): boolean
    settle_$(signal$: AbortSignal): Promise<boolean>
    reveal_$(row$: Row$, signal$: AbortSignal): Promise<boolean>
    acquire_$(index$: number, signal$: AbortSignal): Promise<Row$ | undefined>
}) {
    let live$ = true
    const rows$ = new Map<Row$, {element$: HTMLTableRowElement; disclosure_$(): HTMLDivElement | null}>()
    const cells$ = new Map<Row$, Map<UiTreeColumn$, {element$: HTMLElement}>>()
    const allowed$ = (signal$?: AbortSignal) => live$ && !signal$?.aborted && source$.allowed_$()
    const target$ = (row$: Row$): UiTreeRowTarget$<Row$> | undefined => {
        const registration$ = rows$.get(row$), generation$ = source$.generation_$()
        if (!live$ || !registration$ || !source$.contains_$(row$)) return
        const current$ = () => allowed$() && generation$ === source$.generation_$() && rows$.get(row$) === registration$ && source$.contains_$(row$)
        const enter$ = async (element$: HTMLElement, signal$: AbortSignal, extraCurrent$ = () => true) => {
            const active$ = () => !signal$.aborted && current$() && extraCurrent$() &&
                (element$===registration$.element$?!!uiElementVisibleRect$(element$):uiElementAccessible$(element$))
            return active$() && !!await awaitUiInteraction$(source$.enter_$(active$), signal$) && active$()
        }
        return {
            row$, element$: registration$.element$,
            get rect$() { return uiElementVisibleRect$(registration$.element$) ?? registration$.element$.getBoundingClientRect() },
            get accessible$() { return current$() && !!uiElementVisibleRect$(registration$.element$) },
            async activate_$(signal$) {
                if (!await enter$(registration$.element$, signal$)) return false
                return !!await awaitUiInteraction$(source$.activate_$(row$, () => !signal$.aborted && current$()), signal$) && !signal$.aborted
            },
            get_disclosure_$() {
                const element$ = registration$.disclosure_$()
                if (!current$() || !element$ || !source$.expandable_$(row$)) return
                const same$ = () => registration$.disclosure_$() === element$
                const disclosure$: UiTreePressTarget$<HTMLDivElement> = {
                    element$, get rect$() { return element$.getBoundingClientRect() },
                    get accessible$() { return current$() && same$() && uiElementAccessible$(element$) },
                    async activate_$(signal$) {
                        if (!await enter$(element$, signal$, same$)) return false
                        const expanded$ = source$.expanded_$(row$)
                        element$.click() // Exact owned disclosure, ordinary renderer handler/veto.
                        if (source$.expanded_$(row$) === expanded$ || !await source$.settle_$(signal$)) return false
                        return !!await nextUiLayout$(signal$) && current$() && same$() &&
                            source$.expanded_$(row$) !== expanded$ && !signal$.aborted
                    },
                }
                return disclosure$
            },
        }
    }
    const reveal$ = async (row$: Row$, signal$: AbortSignal) => {
        const generation$ = source$.generation_$()
        if (!allowed$(signal$) || !source$.contains_$(row$) || !await source$.reveal_$(row$, signal$) ||
            !allowed$(signal$) || generation$ !== source$.generation_$()) return
        if (!await nextUiLayout$(signal$) || !allowed$(signal$) || generation$ !== source$.generation_$()) return
        const result$ = target$(row$)
        // The row is rendered; a containing form viewport may still need revealing.
        // Activation retains the ordinary accessible/current guards.
        return result$
    }
    const controller$: UiTreeInteraction$<Row$> = {
        contains_row_$: row$ => live$ && source$.contains_$(row$),
        get_row_$: target$, reveal_row_$: reveal$,
        get_cell_$(row$, column$) {
            const registration$ = cells$.get(row$)?.get(column$), generation$ = source$.generation_$()
            if (!registration$ || !live$ || !source$.contains_$(row$)) return
            const element$ = registration$.element$
            const current$ = () => allowed$() && source$.generation_$() === generation$ &&
                cells$.get(row$)?.get(column$) === registration$ && source$.contains_$(row$) && uiElementAccessible$(element$)
            const activate$ = async (signal$: AbortSignal) => {
                const active$ = () => !signal$.aborted && current$()
                return active$() && !!await awaitUiInteraction$(source$.enter_$(active$), signal$) && active$() && !!await awaitUiInteraction$(source$.activate_$(row$, active$), signal$) && active$()
            }
            const cell$: UiTreeCellTarget$<Row$> = {
                row$, column$, element$, get rect$() { return element$.getBoundingClientRect() },
                get accessible$() { return current$() },
                activate_$: activate$,
                async edit_$(signal$) {
                    if (!await activate$(signal$)) return false
                    const active$ = () => !signal$.aborted && current$()
                    return active$() && await source$.edit_$(row$, column$, active$) && !signal$.aborted
                },
            }
            return cell$
        },
        async reveal_index_$(index$, signal$) {
            const generation$ = source$.generation_$()
            if (!allowed$(signal$) || !Number.isInteger(index$) || index$ < 0) return
            const row$ = await source$.acquire_$(index$, signal$)
            if (!row$ || !allowed$(signal$) || generation$ !== source$.generation_$()) return
            return reveal$(row$, signal$)
        },
    }
    return {
        controller$,
        register_$(row$: Row$, element$: HTMLTableRowElement, disclosure_$: () => HTMLDivElement | null) {
            const entry$ = {element$, disclosure_$}
            rows$.set(row$, entry$)
            const dispose$ = registerNativeUiTarget$(element$, {
                current_$: () => rows$.get(row$) === entry$ && !!target$(row$)?.accessible$,
                activate_$: signal$ => target$(row$)?.activate_$(signal$) ?? false,
            })
            const disclosureElement$ = disclosure_$()
            const disposeDisclosure$ = disclosureElement$ && registerNativeUiTarget$(disclosureElement$, {
                current_$: () => rows$.get(row$) === entry$ && disclosure_$() === disclosureElement$ && !!target$(row$)?.get_disclosure_$()?.accessible$,
                activate_$: signal$ => target$(row$)?.get_disclosure_$()?.activate_$(signal$) ?? false,
            })
            return () => {dispose$(); disposeDisclosure$?.(); if (rows$.get(row$) === entry$) rows$.delete(row$) }
        },
        register_cell_$(row$: Row$, column$: UiTreeColumn$, element$: HTMLElement) {
            let rowCells$ = cells$.get(row$)
            if (!rowCells$) cells$.set(row$, rowCells$ = new Map())
            const entry$ = {element$}
            rowCells$.set(column$, entry$)
            return () => {
                if (rowCells$.get(column$) === entry$) rowCells$.delete(column$)
                if (!rowCells$.size && cells$.get(row$) === rowCells$) cells$.delete(row$)
            }
        },
        cell_element_$(row$: Row$, column$: UiTreeColumn$) {
            return cells$.get(row$)?.get(column$)?.element$
        },
        dispose_$() { live$ = false; rows$.clear(); cells$.clear() },
    }
}
