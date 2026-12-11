import {
    BrowserListSettingsAddress$,
    BrowserSettingsStorage$,
    browserFormSettingsIdentity$,
    browserListSettingsHaveOverrides$,
    readBrowserListSettings$,
    resetBrowserListSettings$,
    resetBrowserListSettingsScope$,
    writeBrowserListSettings$,
} from "src/platform/ui/form/form-browser-settings"

export function checkBrowserSettings$(): string[] {
    class MemoryStorage$ implements BrowserSettingsStorage$ {
        readonly values$ = new Map<string, string>()
        get length() { return this.values$.size }
        key(index$: number) { return [...this.values$.keys()][index$] ?? null }
        getItem(key$: string) { return this.values$.get(key$) ?? null }
        setItem(key$: string, value$: string) { this.values$.set(key$, value$) }
        removeItem(key$: string) { this.values$.delete(key$) }
    }
    const storage$ = new MemoryStorage$()
    const address$ = (form$: string, item$: string, realUser$ = "user-a"): BrowserListSettingsAddress$ => ({
        configuration$: "fixture_local", site$: "site-a", real_user$: realUser$, form$, item$,
    })
    const primary$ = address$("form:101:main:0", "products-list")
    const sibling$ = address$("form:101:main:0", "orders-list")
    const otherUser$ = address$("form:101:main:0", "products-list", "user-b")
    const checks$: string[] = []
    const assert$ = (condition$: unknown, message$: string) => {
        if (!condition$) throw new Error(message$)
        checks$.push(message$)
    }

    assert$(browserFormSettingsIdentity$({code$: -2200}, {list_class$: {code$: 5} as never}) ===
        "form:-2200:main:5", "Default-list forms use their stable list class as the form context")
    assert$(!browserListSettingsHaveOverrides$({version$: 1}) &&
        browserListSettingsHaveOverrides$({version$: 1, hidden_columns$: ["field:1001"]}) &&
        browserListSettingsHaveOverrides$({version$: 1, shown_columns$: ["field:1004"]}) &&
        browserListSettingsHaveOverrides$({version$: 1, group$: {representation$: "tree"}}),
    "Reset availability follows actual browser-setting overrides")

    const firstWrite$ = writeBrowserListSettings$(primary$, 0, {
        version$: 1,
        column_geometry$: {"field:1001": 24},
        column_order$: ["field:1002", "field:1001"],
        hidden_columns$: ["field:1003"],
        shown_columns$: ["field:1004"],
        filter$: {user_setting_id$: "8cb26ea4-6f94-48b7-8e4e-1466844b51cc", payload$: {"1": [1001]}},
        order$: {user_setting_id$: "b6a91b16-c25b-460b-a6cb-14d4113f48fc", payload$: {"1": [1002]}},
        group$: {representation$: "tree", structure$: {
            user_setting_id$: "5b40eb69-0f8b-4f95-9af8-bcf2da7a9084", payload$: {"1": [[1003]]},
        }},
    }, storage$)
    assert$(firstWrite$.saved$ && firstWrite$.generation$ === 0, "Browser settings save a validated versioned sparse payload")
    const stableWire$ = [...storage$.values$.values()][0]
    assert$(stableWire$?.includes('"version":2') && stableWire$.includes('"user_setting_id"') &&
        !stableWire$.includes('version$') && !stableWire$.includes('generation$') && !stableWire$.includes('payload$'),
    "Browser settings persist explicit non-mangled wire keys")
    const firstRead$ = readBrowserListSettings$(primary$, storage$)
    assert$(firstRead$.snapshot$.payload$?.column_geometry$?.["field:1001"] === 24 &&
        firstRead$.snapshot$.payload$?.hidden_columns$?.[0] === "field:1003" &&
        firstRead$.snapshot$.payload$?.shown_columns$?.[0] === "field:1004" &&
        firstRead$.snapshot$.payload$?.group$?.representation$ === "tree" &&
        firstRead$.snapshot$.payload$?.group$?.structure$?.user_setting_id$ === "5b40eb69-0f8b-4f95-9af8-bcf2da7a9084",
    "Browser settings restore geometry, visibility and grouping by stable identities")
    assert$(readBrowserListSettings$(sibling$, storage$).snapshot$.payload$ === undefined &&
        readBrowserListSettings$(otherUser$, storage$).snapshot$.payload$ === undefined,
    "Browser settings isolate list items and real users")

    const reset$ = resetBrowserListSettings$(primary$, firstRead$.snapshot$.generation$, storage$)
    assert$(reset$.saved$ && reset$.generation$ === 1 &&
        readBrowserListSettings$(primary$, storage$).snapshot$.payload$ === undefined,
    "Reset keeps a generation tombstone instead of deleting the key")
    const staleWrite$ = writeBrowserListSettings$(primary$, 0, {version$: 1, hidden_columns$: ["field:1001"]}, storage$)
    assert$(staleWrite$.conflict$ && !staleWrite$.saved$ && staleWrite$.generation$ === 1,
        "A stale tab cannot resurrect settings cleared by reset")
    const currentWrite$ = writeBrowserListSettings$(primary$, 1, {version$: 1, hidden_columns$: ["field:1002"]}, storage$)
    assert$(currentWrite$.saved$ && readBrowserListSettings$(primary$, storage$).snapshot$.payload$?.hidden_columns$?.[0] === "field:1002",
        "A tab that observed the reset generation can save new overrides")

    writeBrowserListSettings$(sibling$, 0, {version$: 1, hidden_columns$: ["field:2001"]}, storage$)
    const primaryKey$ = [...storage$.values$.keys()].find(key$ => storage$.values$.get(key$)?.includes("field:1002"))
    if (!primaryKey$) throw new Error("Primary browser settings key was not created")
    storage$.values$.set(primaryKey$, '{"version$":1,"generation$":1,"payload$":{"version$":1,"column_geometry$":{"field:1001":99999}}}')
    const repaired$ = readBrowserListSettings$(primary$, storage$)
    assert$(repaired$.repaired$ && repaired$.snapshot$.generation$ === 1 && repaired$.snapshot$.payload$ === undefined,
        "Invalid payload is repaired at its own list-settings node")
    assert$(readBrowserListSettings$(sibling$, storage$).snapshot$.payload$?.hidden_columns$?.[0] === "field:2001",
        "Repairing one list-settings node preserves neighboring settings")

    storage$.values$.set(primaryKey$, '{"version$":2,"generation$":1,"payload$":{"version$":2}}')
    const unknownVersion$ = readBrowserListSettings$(primary$, storage$)
    assert$(unknownVersion$.repaired$ && unknownVersion$.snapshot$.payload$ === undefined &&
        readBrowserListSettings$(sibling$, storage$).snapshot$.payload$?.hidden_columns$?.[0] === "field:2001",
    "Unknown envelope versions are dropped without touching neighboring settings")

    storage$.values$.set(primaryKey$, '{"version$":1,"generation$":1,"payload$":{"version$":1,"hidden_columns$":["field:1003"],"filter$":{"user_setting_id$":"8cb26ea4-6f94-48b7-8e4e-1466844b51cc","payload$":{"1":[1001]}},"group$":{"representation$":"tree"}}}')
    const legacyRead$ = readBrowserListSettings$(primary$, storage$)
    assert$(!legacyRead$.repaired$ && legacyRead$.snapshot$.generation$ === 1 &&
        legacyRead$.snapshot$.payload$?.hidden_columns$?.[0] === "field:1003" &&
        legacyRead$.snapshot$.payload$?.filter$?.user_setting_id$ === "8cb26ea4-6f94-48b7-8e4e-1466844b51cc" &&
        legacyRead$.snapshot$.payload$?.group$?.representation$ === "tree",
    "Literal version-one wire settings remain readable across property mangling")

    const unavailable$: BrowserSettingsStorage$ = {
        getItem: () => { throw new Error("storage disabled") },
        setItem: () => { throw new Error("storage disabled") },
        removeItem: () => { throw new Error("storage disabled") },
    }
    const unavailableRead$ = readBrowserListSettings$(primary$, unavailable$)
    assert$(!unavailableRead$.available$ && unavailableRead$.error$ instanceof Error,
        "Unavailable browser storage reports failure without breaking defaults")
    const quotaStorage$: BrowserSettingsStorage$ = {
        getItem: () => null,
        setItem: () => { throw new DOMException("quota", "QuotaExceededError") },
        removeItem: () => undefined,
    }
    const quotaWrite$ = writeBrowserListSettings$(primary$, 0, {version$: 1}, quotaStorage$)
    assert$(!quotaWrite$.saved$ && quotaWrite$.error$ instanceof DOMException,
        "Quota failure is reported instead of claiming a successful save")
    const invalidWrite$ = writeBrowserListSettings$(primary$, 0,
        {version$: 1, column_geometry$: {"field:1001": Number.POSITIVE_INFINITY}}, storage$)
    assert$(!invalidWrite$.saved$ && invalidWrite$.error$ instanceof Error,
        "Non-finite or excessive geometry never enters browser storage")
    const malformedPayloads$ = [
        {version$: 1, column_geometry$: null},
        {version$: 1, group$: null},
        {version$: 1, filter$: {user_setting_id$: "8cb26ea4-6f94-48b7-8e4e-1466844b51cc"}},
        {version$: 2},
    ] as const
    for (const payload$ of malformedPayloads$) {
        // @ts-expect-error Deliberately malformed runtime input must not become a valid sparse payload.
        const result$ = writeBrowserListSettings$(primary$, 1, payload$, storage$)
        if (result$.saved$ || !(result$.error$ instanceof Error)) throw new Error("Malformed runtime settings were accepted")
    }
    checks$.push("Malformed runtime fields and versions are rejected before sparse normalization")
    const scoped$ = new MemoryStorage$()
    const addresses$ = [primary$, sibling$, otherUser$, {...primary$, site$: "site-b"}, {...primary$, configuration$: "other"}]
    for (const address$ of addresses$) writeBrowserListSettings$(address$, 0, {version$: 1, hidden_columns$: ["name"]}, scoped$)
    scoped$.setItem("other-application", "keep")
    resetBrowserListSettingsScope$(primary$, scoped$)
    assert$(addresses$.every((address$, i) => {
        const snapshot$ = readBrowserListSettings$(address$, scoped$).snapshot$
        return i < 2 ? !snapshot$.payload$ && snapshot$.generation$ === 1 : !!snapshot$.payload$ && snapshot$.generation$ === 0
    }) && scoped$.getItem("other-application") === "keep", "Scope reset preserves other users, configurations, sites and applications")
    assert$(writeBrowserListSettings$(sibling$, 0, {version$: 1, hidden_columns$: ["stale"]}, scoped$).conflict$,
        "A stale tab cannot restore settings discarded through the system menu")

    const staticTableAddress$: BrowserListSettingsAddress$ = {
        ...primary$,
        item$: "static-rows",
    }
    const staticWrite$ = writeBrowserListSettings$(staticTableAddress$, 0, {
        version$: 1,
        column_order$: ["field:1", "row:typed$", "field:4"],
        hidden_columns$: ["row:typed$"],
        column_geometry$: {"field:1": 18, "row:typed$": -12},
    }, scoped$)
    const staticRead$ = readBrowserListSettings$(staticTableAddress$, scoped$)
    assert$(staticWrite$.saved$ &&
        staticRead$.snapshot$.payload$?.column_order$?.[1] === "row:typed$" &&
        staticRead$.snapshot$.payload$?.hidden_columns$?.[0] === "row:typed$" &&
        staticRead$.snapshot$.payload$?.column_geometry$?.["row:typed$"] === -12,
        "Static row$ table identities (field:code and row:name) round-trip through mangled browser settings")
    return checks$
}
