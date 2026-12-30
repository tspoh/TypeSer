/**
 * Empty `by_user` disables the requested-user mode. For a repeated parameter,
 * URLSearchParams.get() deliberately selects the first value; outgoing URLs
 * are canonicalized to one occurrence by URLSearchParams.set().
 */
export function requestedUserFromUrl$(source$: string | URL = window.location.href): string {
    return new URL(source$, window.location.href).searchParams.get("by_user") || ""
}

/** Keeps the email separator readable after URLSearchParams has safely encoded the value. */
function applicationUrlText$(url$: URL): string {
    const search$ = url$.search.slice(1).split("&").map(parameter$ => {
        const separator$ = parameter$.indexOf("=")
        if (separator$ < 0 || parameter$.slice(0, separator$) !== "by_user") return parameter$
        return `${parameter$.slice(0, separator$ + 1)}${parameter$.slice(separator$ + 1).replace(/%40/gi, "@")}`
    }).join("&")
    return `${url$.pathname}${search$ ? `?${search$}` : ""}${url$.hash}`
}

/** Adds only `by_user` to a same-origin URL and leaves external URLs untouched. */
export function withRequestedUser$(target$: string | URL, source$: string | URL = window.location.href): string {
    const sourceUrl$ = new URL(source$, window.location.href)
    const targetUrl$ = new URL(target$, sourceUrl$)
    if (targetUrl$.origin !== sourceUrl$.origin) return typeof target$ === "string" ? target$ : target$.href
    const requestedUser$ = requestedUserFromUrl$(sourceUrl$)
    if (requestedUser$) targetUrl$.searchParams.set("by_user", requestedUser$)
    else targetUrl$.searchParams.delete("by_user")
    return applicationUrlText$(targetUrl$)
}

/** Read one zero-based page index. Malformed or ambiguous links open the first tab. */
export function formTabIndex$(url$: URL): number {
    const values$ = url$.searchParams.getAll("tab")
    if (values$.length !== 1 || !/^\d+$/.test(values$[0])) return 0
    const index$ = Number(values$[0])
    return Number.isSafeInteger(index$) ? index$ : 0
}

export function withFormTab$(route$: string, index$: number | undefined): string {
    if (index$ === undefined) return route$
    const url$ = new URL(route$, window.location.href)
    const values$ = url$.searchParams.getAll("tab")
    if (index$ === 0 ? values$.length === 0 : values$.length === 1 && values$[0] === String(index$)) return route$
    if (index$ === 0) url$.searchParams.delete("tab")
    else url$.searchParams.set("tab", String(index$))
    return applicationUrlText$(url$)
}

/** Replace the complete set of form-owned result parameters, including cleared values. */
export function withResultQuery$(route$: string, values$?: Readonly<Record<string, string | null>>): string {
    if (!values$) return route$
    const url$ = new URL(route$, window.location.href)
    for (const [name$, value$] of Object.entries(values$)) {
        if (value$ === null) url$.searchParams.delete(name$)
        else url$.searchParams.set(name$, value$)
    }
    // Different tabs can have incompatible row keys.
    for (const key$ of ["row", "open", "new"]) url$.searchParams.delete(key$)
    return applicationUrlText$(url$)
}

/** Keep form-local parameters on their own route unless the destination supplies them. */
export function withNavigationContext$(target$: string | URL, source$: string | URL = window.location.href): string {
    const sourceUrl$ = new URL(source$, window.location.href)
    const targetUrl$ = new URL(target$, sourceUrl$)
    if (targetUrl$.origin !== sourceUrl$.origin) return typeof target$ === "string" ? target$ : target$.href
    const targetParameters$ = new URLSearchParams(targetUrl$.search)
    const targetSpecifiesRequestedUser$ = targetParameters$.has("by_user")
    targetUrl$.search = sourceUrl$.search
    if (targetUrl$.pathname !== sourceUrl$.pathname) {
        for (const key$ of ["row", "open", "tab", "skdVariant"]) targetUrl$.searchParams.delete(key$)
    }
    for (const key$ of new Set(targetParameters$.keys())) targetUrl$.searchParams.delete(key$)
    for (const [key$, value$] of targetParameters$) targetUrl$.searchParams.append(key$, value$)
    if (!targetUrl$.hash) targetUrl$.hash = sourceUrl$.hash
    if (targetSpecifiesRequestedUser$) {
        const requestedUser$ = targetParameters$.get("by_user") || ""
        if (requestedUser$) targetUrl$.searchParams.set("by_user", requestedUser$)
        else targetUrl$.searchParams.delete("by_user")
        return applicationUrlText$(targetUrl$)
    }
    return withRequestedUser$(targetUrl$, sourceUrl$)
}
