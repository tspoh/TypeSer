import {valuesIncludingInherited} from "src/platform/core/helpers"
import {fieldAppliesToObject$, objectIsFolder$} from "src/platform/metadata/hierarchy"
import {attr_collection, attr_memory, attr_memory_union, type attr_field, type Md_root, md_object} from "src/platform/metadata/metadata"
import {Tree, type Row} from "src/platform/metadata/impl-tree"
import {choiceValueIsFilled$} from "src/platform/runtime/choice-parameters"

export type MissingField$ = {
    field$: attr_field
    path$: readonly string[]
    labels$: readonly string[]
    table$?: Tree<any>
    row$?: Row<any>
    parents$?: readonly {table$: Tree<any>, row$: Row<any>}[]
    collection$?: Tree<any>
}

/** The list command has the document but no object form to address. */
export function requireFilledForPosting$(document$: md_object) {
    const missing$ = missingRequiredFields$(document$, document$.metadata_$)
    if (missing$.length) throw new Error(`${String(document$)} — required fields: ${missing$.map(issue$ => issue$.labels$.join(" / ")).join(", ")}`)
}

/** Inspect owned values only. Skip whole row sets whose type has no rules. */
export function missingRequiredFields$(object$: object, type$: Md_root): MissingField$[] {
    const result$: MissingField$[] = []
    const fields$ = new Map<Md_root, attr_field[]>()
    // Propagate requirements backwards through the whole component before caching
    // any field list. Optional recursive edges can lead back to a required field.
    function relevant$(type$: Md_root): attr_field[] {
        const known$ = fields$.get(type$)
        if (known$) return known$
        const candidates$ = new Map<Md_root, attr_field[]>()
        const owners$ = new Map<Md_root, Md_root[]>()
        const needed$ = new Set<Md_root>()
        const pending$ = new Set([type$])
        for (const owner$ of pending$) {
            const attributes$ = valuesIncludingInherited(owner$.fields_$)
            candidates$.set(owner$, attributes$)
            for (const field$ of attributes$) {
                if (field$.required$ || field$ instanceof attr_memory_union) needed$.add(owner$)
                if (!(field$ instanceof attr_memory || field$ instanceof attr_collection) || !field$.value_type$) continue
                const child$ = field$.value_type$
                pending$.add(child$)
                if (!owners$.has(child$)) owners$.set(child$, [])
                owners$.get(child$)!.push(owner$)
            }
        }
        for (const child$ of needed$) for (const owner$ of owners$.get(child$) ?? []) needed$.add(owner$)
        for (const [owner$, attributes$] of candidates$) {
            fields$.set(owner$, attributes$.filter(field$ =>
                field$.required$ || field$ instanceof attr_memory_union ||
                (field$ instanceof attr_memory || field$ instanceof attr_collection) &&
                field$.value_type$ && needed$.has(field$.value_type$)))
        }
        return fields$.get(type$)!
    }
    const ancestors$ = new Set<object>()
    function inspect$(current$: object, owner$: Md_root, path$: string[], labels$: string[], table$?: Tree<any>, row$?: Row<any>, parents$?: MissingField$["parents$"]) {
        if (ancestors$.has(current$)) return
        ancestors$.add(current$)
        for (const field$ of relevant$(owner$)) {
            if (!fieldAppliesToObject$(field$, owner$, objectIsFolder$(current$))) continue
            const value$: unknown = Reflect.get(current$, field$.name$)
            const next$ = [...path$, field$.name$]
            const titles$ = [...labels$, field$.description$ || field$.name$]
            if (field$.required$ && !choiceValueIsFilled$(value$, field$.value_type$)) {
                result$.push({field$, path$: next$, labels$: titles$, table$, row$, parents$,
                    collection$: value$ instanceof Tree ? value$ : undefined})
            }
            if (field$ instanceof attr_collection && value$ instanceof Tree && field$.value_type$ && relevant$(field$.value_type$).length) {
                const parentRows$ = table$ && row$ ? [...(parents$ ?? []), {table$, row$}] : undefined
                let index$ = 0
                for (const child$ of value$.iterate(true)) {
                    inspect$(child$, field$.value_type$, [], [...titles$, String(++index$)], value$, child$, parentRows$)
                }
            } else if ((field$ instanceof attr_memory || field$ instanceof attr_memory_union) && value$ instanceof md_object) {
                inspect$(value$, value$.metadata_$, next$, titles$, table$, row$, parents$)
            }
        }
        ancestors$.delete(current$)
    }
    inspect$(object$, type$, [], [])
    return result$
}
