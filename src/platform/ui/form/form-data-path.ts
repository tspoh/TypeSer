// Resolve before stripping the leaf. A registry lookup names the control itself,
// while a binding to a declared field of the same name edits the main object.
export function pathRoot$(source: any, path: readonly string[], mode$: "read" | "binding") {
    const key$ = path[0]
    if (!key$ || !source?.form_class_$ || key$ in {control_items_$: 1} || key$ in source.form_class_$.fields_$) return source
    const main$ = source.parameters$?.main$
    if (!main$?.metadata_$?.fields_$?.[key$]) return source
    if (path.length > 1 && key$ in {items$: 1} && Object.hasOwn(source.items$, path[1])) {
        // Explicit item paths start at control_items_$. For a shared items$ prefix,
        // keep legacy control lookups unless the model declares the entire binding.
        if (mode$ === "read" && path.length === 2) return source
        let field$ = main$.metadata_$.fields_$[key$]
        for (let i$ = 1; i$ < path.length; i$++) {
            field$ = field$.value_type$?.fields_$?.[path[i$]]
            if (!field$) return source
        }
    }
    return main$
}

export function getFormDataByPath(source: any, path: readonly string[], rowSource?: any, mode$: "read" | "binding" = "read") {
    if (path[0] in {row$: 1}) {
        for (let i = 1; i < path.length; i++) rowSource = rowSource?.[path[i]]
        return rowSource
    }
    return getDataByPath(pathRoot$(source, path, mode$), path)
}

export function getFormBinding$(source: any, path: readonly string[]) {
    return getFormDataByPath(source, path, undefined, "binding")
}

export function formPathOwner$(source: any, path: readonly string[], rowSource?: any) {
    const fromRow$ = path[0] in {row$: 1}
    let owner$ = fromRow$ ? rowSource : pathRoot$(source, path, "binding")
    for (let i = fromRow$ ? 1 : 0; i < path.length - 1; i++) owner$ = owner$?.[path[i]]
    return owner$
}

export function getAttributeByPath(source: any, path: readonly string[], rowSource?: any) {
    const owner$ = formPathOwner$(source, path, rowSource)
    const key$ = path.at(-1)!
    return owner$?.static_fields_$?.[key$] ?? owner$?.metadata_$?.fields_$?.[key$]
}

export function getDataByPath(source: any, path: readonly string[]) {
    for (const p of path) source = source?.[p]
    return source
}
