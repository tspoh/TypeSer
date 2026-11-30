/** Values are the validated, lossless ID-mode wire form, not captions or hydrated objects. */
export type DynamicViewBranchValue$ = null | string | number | boolean | readonly DynamicViewBranchValue$[]

export type DynamicViewGroupKeyPart$ = {
    readonly field_path$: readonly number[]
    readonly type_id$: string
    readonly value$: DynamicViewBranchValue$
}

function assertBranchValue$(value$: DynamicViewBranchValue$): void {
    if (value$ === null || typeof value$ === "string" || typeof value$ === "boolean") return
    if (typeof value$ === "number" && Number.isFinite(value$)) return
    if (Array.isArray(value$)) {
        value$.forEach(assertBranchValue$)
        return
    }
    throw new Error("Invalid Dynamic View branch wire value")
}

/** Detail identity follows the existing full-key JSON codec, independent of placement. */
export function dynamicViewDetailIdentity$(key$: DynamicViewBranchValue$): string {
    assertBranchValue$(key$)
    if (key$ === null || Array.isArray(key$) && !key$.length)
        throw new Error("Dynamic View detail identity is empty")
    return `d:${JSON.stringify(key$)}`
}

/** The synthetic root has no business key; parent identity is a real main-source ref. */
export function dynamicViewSourceScopeIdentity$(parentKey$: string | null): string {
    if (parentKey$ !== null && !parentKey$) throw new Error("Source parent identity is empty")
    return `s:${JSON.stringify(parentKey$)}`
}

/** Full typed prefix distinguishes equal second-level values under different parents. */
export function dynamicViewGroupScopeIdentity$(prefix$: readonly DynamicViewGroupKeyPart$[]): string {
    for (const part$ of prefix$) {
        if (!part$.field_path$.length || part$.field_path$.some(id$ => !Number.isSafeInteger(id$) || id$ === 0) ||
            !part$.type_id$) throw new Error("Invalid Dynamic View group field identity")
        assertBranchValue$(part$.value$)
    }
    return `g:${JSON.stringify(prefix$.map(part$ => [part$.field_path$, part$.type_id$, part$.value$]))}`
}

/** One server window describes one sibling scope, never the visible table total. */
export type DynamicViewBranchNode$<Payload$> = {
    readonly identity$: string
    readonly payload$: Payload$
    readonly has_children$: boolean
    readonly children_scope$?: string
    /** Only root versus nested is needed by initial levels 0/1/-1. */
    readonly depth$?: number
}

export type DynamicViewBranchWindow$<Payload$> = {
    /** One server statement/response token, never a configuration version. */
    readonly snapshot$: string
    readonly scope$: string
    readonly before$: number
    readonly after$: number
    readonly rows$: readonly DynamicViewBranchNode$<Payload$>[]
    /** Open parent rows outside the page, positioned by the same SQL statement. */
    readonly retained$?: readonly {readonly position$: number; readonly node$: DynamicViewBranchNode$<Payload$>}[]
    /** Positions/identities of previously loaded open branches, without business payload. */
    readonly anchors$?: readonly {readonly position$: number; readonly node$: Omit<DynamicViewBranchNode$<Payload$>, "payload$">}[]
}

export type DynamicViewVisibleSegment$<Payload$> = {
    readonly scope$: string
    readonly scope_position$: number
    readonly start$: number
    readonly length$: number
    /** Absence means an unloaded interval, not an empty or selectable business row. */
    readonly node$?: DynamicViewBranchNode$<Payload$>
    readonly anchor$?: Omit<DynamicViewBranchNode$<Payload$>, "payload$">
}

type BranchState$<Payload$> = {
    snapshot$: string
    total$: number
    rows$: Map<number, DynamicViewBranchNode$<Payload$>>
    anchors$: Map<number, Omit<DynamicViewBranchNode$<Payload$>, "payload$">>
    touched$: number
}

/**
 * Shared visible preorder for source-parent and ordinary-group sibling windows.
 * Scope and node identities are validated, canonical wire identities supplied by
 * the Dynamic View decoder; captions and runtime Tree row IDs are never keys.
 */
export class DynamicViewBranchIndex$<Payload$> {
    private readonly scopes_$ = new Map<string, BranchState$<Payload$>>()
    private readonly expanded_$ = new Set<string>()
    private clock_$ = 0
    private generation_$ = 0

    constructor(readonly payload_budget_$: number, readonly initial_tree_view_level$: number = 0) {
        if (!Number.isSafeInteger(payload_budget_$) || payload_budget_$ < 1)
            throw new Error("Branch payload budget must be a positive safe integer")
        if (![0, 1, -1].includes(initial_tree_view_level$)) throw new Error("Invalid initial tree view level")
    }

    get generation$() { return this.generation_$ }
    get payload_count$() {
        let count$ = 0
        for (const branch$ of this.scopes_$.values()) count$ += branch$.rows$.size
        return count$
    }

    invalidate_$() {
        this.generation_$++
        this.scopes_$.clear()
        this.expanded_$.clear()
    }

    scope_total_$(scope$: string) { return this.scopes_$.get(scope$)?.total$ }
    placement_of_identity_$(identity$: string): {scope$: string; position$: number} | undefined {
        for (const [scope$, state$] of this.scopes_$) {
            for (const [position$, node$] of new Map([...state$.anchors$, ...state$.rows$])) {
                if (node$.identity$ === identity$) return {scope$, position$}
            }
        }
    }
    scope_cached_count_$(scope$: string) { return this.scopes_$.get(scope$)?.rows$.size ?? 0 }
    retained_identities_$(scope$: string): readonly string[] {
        return [...(this.scopes_$.get(scope$)?.anchors$.values() ?? [])]
            .filter(node$ => this.is_expanded_parent_$(node$) && this.scopes_$.has(node$.children_scope$!))
            .map(node$ => node$.identity$)
    }
    scope_complete_$(scope$: string) {
        const state$ = this.scopes_$.get(scope$)
        return !!state$ && state$.rows$.size === state$.total$
    }
    get expansion_rows$(): readonly string[] { return [...this.expanded_$] }
    replace_expansion_$(identities$: readonly string[]) {
        if (identities$.some(identity$ => !identity$) || new Set(identities$).size !== identities$.length)
            throw new Error("Invalid tree expansion identities")
        this.expanded_$.clear()
        identities$.forEach(identity$ => this.expanded_$.add(identity$))
    }
    is_expanded_$(identity$: string, depth$?: number) {
        if (depth$ === undefined) {
            for (const scope$ of this.scopes_$.values()) {
                const node$ = [...scope$.anchors$.values(), ...scope$.rows$.values()].find(node$ => node$.identity$ === identity$)
                if (node$) { depth$ = node$.depth$ ?? 0; break }
            }
        }
        const initial$ = this.initial_tree_view_level$ === -1 || this.initial_tree_view_level$ === 1 && (depth$ ?? 0) === 0
        return initial$ !== this.expanded_$.has(identity$)
    }

    private is_expanded_parent_$(node$: Omit<DynamicViewBranchNode$<Payload$>, "payload$">) {
        return !!node$.children_scope$ && this.is_expanded_$(node$.identity$, node$.depth$)
    }

    set_expanded_$(identity$: string, expanded$: boolean, depth$?: number) {
        if (!identity$) throw new Error("Branch node identity is empty")
        if (this.is_expanded_$(identity$, depth$) !== expanded$) {
            if (this.expanded_$.has(identity$)) this.expanded_$.delete(identity$)
            else this.expanded_$.add(identity$)
        }
    }

    replace_window_$(window$: DynamicViewBranchWindow$<Payload$>, generation$: number): boolean {
        if (generation$ !== this.generation_$) return false
        const {snapshot$, scope$, before$, after$, rows$, retained$ = [], anchors$ = []} = window$
        if (!snapshot$ || !scope$ || !Number.isSafeInteger(before$) || before$ < 0 ||
            !Number.isSafeInteger(after$) || after$ < 0 || !Array.isArray(rows$) ||
            rows$.length + retained$.length > this.payload_budget_$ ||
            !Number.isSafeInteger(before$ + rows$.length + after$) ||
            before$ + rows$.length + after$ > 2147483647)
            throw new Error("Invalid Dynamic View branch window bounds")
        const identities$ = new Set<string>()
        const nextRows$ = new Map<number, DynamicViewBranchNode$<Payload$>>()
        const nextAnchors$ = new Map<number, Omit<DynamicViewBranchNode$<Payload$>, "payload$">>()
        for (let index$ = 0; index$ < rows$.length; index$++) {
            const node$ = rows$[index$]
            if (!node$ || !node$.identity$ || identities$.has(node$.identity$) ||
                typeof node$.has_children$ !== "boolean" ||
                node$.has_children$ !== !!node$.children_scope$ || node$.children_scope$ === scope$)
                throw new Error("Invalid or duplicated Dynamic View branch node")
            identities$.add(node$.identity$)
            nextRows$.set(before$ + index$, node$)
        }
        for (const {position$, node$} of retained$) {
            if (!Number.isSafeInteger(position$) || position$ < 0 || position$ >= before$ + rows$.length + after$ ||
                nextRows$.has(position$) || !node$?.identity$ || identities$.has(node$.identity$) ||
                typeof node$.has_children$ !== "boolean" || node$.has_children$ !== !!node$.children_scope$ ||
                node$.children_scope$ === scope$)
                throw new Error("Invalid retained Dynamic View parent position")
            identities$.add(node$.identity$)
            nextRows$.set(position$, node$)
        }
        const oldState$ = this.scopes_$.get(scope$)
        const total$ = before$ + rows$.length + after$
        for (const {position$, node$} of anchors$) {
            if (!Number.isSafeInteger(position$) || position$ < 0 || position$ >= total$ ||
                nextRows$.has(position$) || nextAnchors$.has(position$) || !node$.identity$ ||
                identities$.has(node$.identity$) || !node$.has_children$ || !node$.children_scope$ || node$.children_scope$ === scope$)
                throw new Error("Invalid Dynamic View branch anchor")
            identities$.add(node$.identity$)
            nextAnchors$.set(position$, node$)
        }
        if (oldState$?.snapshot$ === snapshot$ && oldState$.total$ === total$) {
            for (const [position$, node$] of oldState$.anchors$) {
                if (!nextRows$.has(position$) && !nextAnchors$.has(position$) && !identities$.has(node$.identity$))
                    nextAnchors$.set(position$, node$)
            }
            // Only fragments of the very same SQL statement can be joined.
            // Equal totals or a shared configuration version do not prove that
            // two separately acquired windows describe one ordered snapshot.
            for (const [position$, node$] of oldState$.rows$) {
                if (!nextRows$.has(position$) && !identities$.has(node$.identity$))
                    nextRows$.set(position$, node$)
            }
            // A single long branch is bounded too. Prefer the fresh window;
            // old cached positions are the first candidates for eviction.
            // Expanded parents anchor loaded child scopes in the visible preorder.
            for (const [position$, node$] of oldState$.rows$) {
                if (nextRows$.size <= this.payload_budget_$) break
                if ((position$ < before$ || position$ >= before$ + rows$.length) &&
                    !this.is_expanded_parent_$(node$))
                    nextRows$.delete(position$)
            }
        }
        for (const [position$, node$] of nextRows$) if (node$.children_scope$) {
            const {payload$: _payload$, ...anchor$} = node$
            nextAnchors$.set(position$, anchor$)
        }
        // Validation finishes before any branch state or expansion can change.
        for (const [otherScope$, state$] of this.scopes_$) {
            if (otherScope$ === scope$) continue
            for (const [position$, node$] of state$.rows$) {
                if (identities$.has(node$.identity$)) state$.rows$.delete(position$)
            }
            for (const [position$, node$] of state$.anchors$) {
                if (identities$.has(node$.identity$)) state$.anchors$.delete(position$)
            }
        }
        this.scopes_$.set(scope$, {snapshot$, total$, rows$: nextRows$, anchors$: nextAnchors$, touched$: ++this.clock_$})
        this.trim_payload_$(scope$)
        return true
    }

    private ancestor_identities_$(protectedScope$: string): ReadonlySet<string> {
        const ancestors$ = new Set<string>()
        let childScope$: string | undefined = protectedScope$
        while (childScope$) {
            let parentScope$: string | undefined
            for (const [scope$, state$] of this.scopes_$) {
                const parent$ = [...state$.anchors$.values()].find(node$ => node$.children_scope$ === childScope$)
                if (!parent$) continue
                if (ancestors$.has(parent$.identity$)) throw new Error("Cyclic Dynamic View branch ancestry")
                ancestors$.add(parent$.identity$)
                parentScope$ = scope$
                break
            }
            childScope$ = parentScope$
        }
        return ancestors$
    }

    window_capacity_$(scope$: string, requested$: number): number {
        const capacity$ = this.payload_budget_$ - this.ancestor_identities_$(scope$).size
        if (capacity$ < 1) throw new Error("Dynamic View branch depth exceeds payload budget")
        return Math.min(requested$, capacity$)
    }

    private trim_payload_$(protectedScope$: string) {
        const ancestors$ = this.ancestor_identities_$(protectedScope$)
        while (this.payload_count$ > this.payload_budget_$) {
            let oldestScope$: string | undefined
            let oldestTouched$ = Number.POSITIVE_INFINITY
            // Prefer ordinary rows, but open parents are compact anchors too;
            // only ancestors of the new window need their payload for rendering.
            for (const parents$ of [false, true]) {
                for (const [scope$, state$] of this.scopes_$) {
                    if (scope$ === protectedScope$ || state$.touched$ >= oldestTouched$ ||
                        ![...state$.rows$.values()].some(node$ => !ancestors$.has(node$.identity$) &&
                            (parents$ || !this.is_expanded_parent_$(node$)))) continue
                    oldestScope$ = scope$
                    oldestTouched$ = state$.touched$
                }
                if (oldestScope$) break
            }
            // A maximum-size page may itself fill the budget. Evict its far end;
            // its exact scope bounds remain addressable and can be read again.
            if (!oldestScope$) {
                oldestScope$ = protectedScope$
                if (![...this.scopes_$.get(oldestScope$)!.rows$.values()].some(node$ => !ancestors$.has(node$.identity$)))
                    throw new Error("Dynamic View branch depth exceeds payload budget")
            }
            const rows$ = this.scopes_$.get(oldestScope$)!.rows$
            for (const [position$, node$] of oldestScope$ === protectedScope$ ? [...rows$].reverse() : rows$) {
                if (this.payload_count$ <= this.payload_budget_$) break
                if (!ancestors$.has(node$.identity$)) rows$.delete(position$)
            }
        }
    }

    visible_segments_$(rootScope$: string): readonly DynamicViewVisibleSegment$<Payload$>[] {
        const result$: DynamicViewVisibleSegment$<Payload$>[] = []
        const stack$ = new Set<string>()
        let visibleStart$ = 0
        const appendScope$ = (scope$: string): void => {
            const branch$ = this.scopes_$.get(scope$)
            if (!branch$) throw new Error(`Unknown Dynamic View branch scope ${scope$}`)
            if (stack$.has(scope$)) throw new Error(`Cyclic Dynamic View branch scope ${scope$}`)
            stack$.add(scope$)
            let previousEnd$ = 0
            for (const [position$, anchor$] of [...new Map([...branch$.anchors$, ...branch$.rows$])].sort(([left$], [right$]) => left$ - right$)) {
                const node$ = branch$.rows$.get(position$)
                if (position$ < previousEnd$ || position$ >= branch$.total$)
                    throw new Error(`Invalid cached Dynamic View branch position ${position$}`)
                if (position$ > previousEnd$) {
                    const length$ = position$ - previousEnd$
                    result$.push({scope$, scope_position$: previousEnd$, start$: visibleStart$, length$})
                    visibleStart$ += length$
                }
                result$.push({scope$, scope_position$: position$, start$: visibleStart$++, length$: 1, node$, anchor$})
                previousEnd$ = position$ + 1
                if (this.is_expanded_$(anchor$.identity$, anchor$.depth$) && anchor$.children_scope$ && this.scopes_$.has(anchor$.children_scope$))
                    appendScope$(anchor$.children_scope$)
            }
            if (previousEnd$ < branch$.total$) {
                const length$ = branch$.total$ - previousEnd$
                result$.push({scope$, scope_position$: previousEnd$, start$: visibleStart$, length$})
                visibleStart$ += length$
            }
            stack$.delete(scope$)
        }
        appendScope$(rootScope$)
        return result$
    }

    visible_position_$(rootScope$: string, index$: number): DynamicViewVisibleSegment$<Payload$> | undefined {
        if (!Number.isSafeInteger(index$) || index$ < 0) return undefined
        const segments$ = this.visible_segments_$(rootScope$)
        let low$ = 0
        let high$ = segments$.length - 1
        while (low$ <= high$) {
            const middle$ = (low$ + high$) >>> 1
            const segment$ = segments$[middle$]
            if (index$ < segment$.start$) high$ = middle$ - 1
            else if (index$ >= segment$.start$ + segment$.length$) low$ = middle$ + 1
            else return segment$
        }
        return undefined
    }

    visible_total_$(rootScope$: string): number {
        const segments$ = this.visible_segments_$(rootScope$)
        const last$ = segments$.at(-1)
        return last$ ? last$.start$ + last$.length$ : 0
    }

    visible_identity_position_$(rootScope$: string, identity$: string): number | undefined {
        return this.visible_segments_$(rootScope$).find(segment$ => (segment$.node$ ?? segment$.anchor$)?.identity$ === identity$)?.start$
    }

    /** Re-read the visible part of one sibling scope in one snapshot, including loaded rows beside a gap. */
    missing_window_$(rootScope$: string, top$: number, screen$: number, maxRows$: number, preferredIndex$?: number):
        {scope$: string; position$: number; size$: number} | undefined {
        if (!Number.isFinite(top$) || top$ < 0 || !Number.isFinite(screen$) || screen$ <= 0 ||
            !Number.isSafeInteger(maxRows$) || maxRows$ < 1 ||
            preferredIndex$ !== undefined && (!Number.isSafeInteger(preferredIndex$) || preferredIndex$ < 0))
            throw new Error("Invalid Dynamic View branch viewport")
        const segments$ = this.visible_segments_$(rootScope$)
        const total$ = segments$.at(-1) ? segments$.at(-1)!.start$ + segments$.at(-1)!.length$ : 0
        const start$ = Math.min(Math.floor(top$), Math.max(0, total$ - 1))
        const end$ = Math.min(total$, Math.ceil(top$ + screen$))
        // Hydrate an evicted ancestor before materializing its visible descendants.
        for (const segment$ of segments$) {
            if (segment$.start$ >= end$ || segment$.start$ + segment$.length$ <= start$) continue
            let scope$: string | undefined = segment$.scope$
            let missingParent$: DynamicViewVisibleSegment$<Payload$> | undefined
            while (scope$ && scope$ !== rootScope$) {
                const parent$ = segments$.find(candidate$ => candidate$.anchor$?.children_scope$ === scope$)
                if (!parent$) break
                if (!parent$.node$) missingParent$ = parent$
                scope$ = parent$.scope$
            }
            if (missingParent$) {
                // A fresh response replaces this scope: include visible siblings
                // so ancestor hydration cannot evict them and oscillate forever.
                let first$ = missingParent$.scope_position$
                let last$ = first$ + 1
                for (const sibling$ of segments$) {
                    if (sibling$.scope$ !== missingParent$.scope$ || sibling$.start$ >= end$ ||
                        sibling$.start$ + sibling$.length$ <= start$) continue
                    first$ = Math.min(first$, sibling$.scope_position$ + Math.max(start$ - sibling$.start$, 0))
                    last$ = Math.max(last$, sibling$.scope_position$ + Math.min(end$ - sibling$.start$, sibling$.length$))
                }
                return {scope$: missingParent$.scope$, position$: first$,
                    size$: this.window_capacity_$(missingParent$.scope$, Math.min(maxRows$, last$ - first$))}
            }
        }
        const unopened$ = segments$.find(segment$ => segment$.node$?.children_scope$ &&
            this.is_expanded_$(segment$.node$.identity$, segment$.node$.depth$) &&
            !this.scopes_$.has(segment$.node$.children_scope$) && segment$.start$ < end$)
        if (unopened$?.node$?.children_scope$)
            return {scope$: unopened$.node$.children_scope$, position$: 0,
                size$: this.window_capacity_$(unopened$.node$.children_scope$, maxRows$)}
        const missing$ = preferredIndex$ === undefined ? undefined : segments$.find(segment$ =>
            !segment$.node$ && preferredIndex$ >= segment$.start$ &&
            preferredIndex$ < segment$.start$ + segment$.length$)
        const target$ = missing$ ?? segments$.find(segment$ => !segment$.node$ &&
            segment$.start$ < end$ && segment$.start$ + segment$.length$ > start$)
        if (!target$) return
        const scopeTotal$ = this.scopes_$.get(target$.scope$)!.total$
        const size$ = this.window_capacity_$(target$.scope$, Math.min(maxRows$, scopeTotal$))
        let first$ = scopeTotal$
        let last$ = 0
        for (const segment$ of segments$) {
            if (segment$.scope$ !== target$.scope$ || segment$.start$ >= end$ ||
                segment$.start$ + segment$.length$ <= start$) continue
            first$ = Math.min(first$, segment$.scope_position$ + Math.max(start$, segment$.start$) - segment$.start$)
            last$ = Math.max(last$, segment$.scope_position$ + Math.min(end$, segment$.start$ + segment$.length$) - segment$.start$)
        }
        const missingPosition$ = target$.scope_position$ + Math.max(start$, target$.start$) - target$.start$
        const span$ = last$ - first$
        const desired$ = span$ <= size$
            ? first$ - Math.floor((size$ - span$) / 2)
            : missingPosition$ - Math.floor(size$ / 2)
        return {scope$: target$.scope$, position$: Math.max(0, Math.min(desired$, scopeTotal$ - size$)), size$}
    }
}
