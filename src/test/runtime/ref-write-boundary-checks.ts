import type {MdJsonInstance, MdModelClassSpec, SpecFields, SpecStaticValues, SpecValues} from "src/platform/types/types"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_memory, attr_ref, attr_scalar, attr_scalar_list, attr_table, attr_tree, attr_type, md_form, md_memory_object, md_object_with_empty, md_persistent, md_root, registerType, sys_horizontal_align, sys_integer, sys_string, sys_timestamp} from "src/platform/metadata/metadata"
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {copyRefOwnedValue$, hydrateRefTargetFields$, hydrateVersionedRefPresentation$, isReadonlyPersistentReceiver$, refKnownVersion$, refTarget$, type Ref} from "src/platform/runtime/impl-ref"
import {path} from "src/platform/metadata/metadata-path"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import {persistentObjectDelete$, persistentObjectWrite$} from "src/platform/runtime/persistent-runtime-api"
import {STORE_PATH} from "src/platform/core/constants"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {gAllOpenForms} from "src/platform/runtime/globals"

/** Real descriptors and canonical caches; no server request or application-object mutation. */
export async function checkRefWriteBoundary$(): Promise<string[]> {
    const passed$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} Ref write boundary checks`)
        passed$.push(name$)
    }
    function rejectSet$(receiver$: object, key$: string, value$: unknown, name$: string) {
        let error$: unknown
        try { Reflect.set(receiver$, key$, value$) } catch (caught$) { error$ = caught$ }
        assert$(error$ instanceof Error && /cannot modify a canonical reference target/.test(error$.message), name$)
    }
    async function rejectOperation$(receiver$: object, operation$: typeof persistentObjectWrite$, name$: string) {
        let error$: unknown
        try { await Reflect.apply(operation$, receiver$, []) } catch (caught$) { error$ = caught$ }
        assert$(error$ instanceof Error && /requires an editable persistent object/.test(error$.message), name$)
    }
    function rejectMutation$(operation$: () => unknown, name$: string) {
        let error$: unknown
        try {operation$()} catch (caught$) {error$ = caught$}
        assert$(error$ instanceof Error && /cannot modify a canonical reference target/.test(error$.message), name$)
    }
    class leaf$ extends md_memory_object {
        declare amount$: number
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63405} satisfies SpecStaticValues<typeof leaf$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}} satisfies SpecFields<typeof leaf$>)} satisfies MdModelClassSpec<typeof leaf$>)
    }
    class row$ extends md_memory_object {
        declare amount$: number
        declare inner$: leaf$
        declare link$: Ref<base$>
        declare alignment$: sys_horizontal_align
        declare token$: typeof md_root
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63401} satisfies SpecStaticValues<typeof row$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, inner$: {role: attr_memory, type: leaf$, code$: 2}, link$: {role: attr_ref, type: base$, code$: 3}, alignment$: {role: attr_memory, type: sys_horizontal_align, code$: 4}, token$: {role: attr_type, type: md_root, code$: 5}} satisfies SpecFields<typeof row$>)} satisfies MdModelClassSpec<typeof row$>)
    }
    class base$ extends md_persistent {
        declare name$: string
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63402} satisfies SpecStaticValues<typeof base$>), instanceFields$: () => ({name$: {role: attr_scalar, type: sys_string, code$: 1}} satisfies SpecFields<typeof base$>)} satisfies MdModelClassSpec<typeof base$>)
    }
    class identity$ extends md_object_with_empty {
        declare amount$: number
        declare peer$: identity$
        declare static readonly first$: identity$
        declare static readonly second$: identity$
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63407} satisfies SpecStaticValues<typeof identity$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, peer$: {role: attr_memory, type: identity$, code$: 2}} satisfies SpecFields<typeof identity$>), values$: () => ({first$: {amount$: 1, peer$: identity$.second$}, second$: {amount$: 2}} satisfies SpecValues<typeof identity$>)} satisfies MdModelClassSpec<typeof identity$>)
    }
    class singleton$ extends md_object_with_empty {
        declare amount$: number
        declare amounts$: attr_list_wrapper<typeof sys_integer>
        declare peer$: identity$
        declare static readonly first$: singleton$
        declare static readonly second$: singleton$
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63406} satisfies SpecStaticValues<typeof singleton$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, amounts$: {role: attr_scalar_list, type: sys_integer, code$: 2}, peer$: {role: attr_memory, type: identity$, code$: 3}} satisfies SpecFields<typeof singleton$>), values$: () => ({first$: {amount$: 6, amounts$: [7], peer$: identity$.second$}, second$: {amount$: 8, peer$: identity$.first$}} satisfies SpecValues<typeof singleton$>)} satisfies MdModelClassSpec<typeof singleton$>)
    }
    class node$ extends base$ {
        declare amount$: number
        declare locked$: number
        declare predefined_name$: string
        declare link$: Ref<node$>
        declare nested$: row$
        declare amounts$: attr_list_wrapper<typeof sys_integer>
        declare rows$: attr_table_wrapper<row$>
        declare tree$: attr_tree_wrapper<row$>
        declare locked_nested$: row$
        declare locked_rows$: attr_table_wrapper<row$>
        declare singleton$: singleton$
        declare static readonly first$: Ref<node$>
        declare static readonly second$: Ref<node$>
        declare static readonly zero$: Ref<node$>
        static spec_$ = registerType(this, {
            staticFieldValues$: () => ({code$: 63403} satisfies SpecStaticValues<typeof node$>),
            instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 2}, locked$: {role: attr_scalar, type: sys_integer, code$: 3, frozen$: true}, predefined_name$: {role: attr_scalar, type: sys_string, code$: 4}, link$: {role: attr_ref, type: node$, code$: 5}, nested$: {role: attr_memory, type: row$, code$: 6}, amounts$: {role: attr_scalar_list, type: sys_integer, code$: 7}, rows$: {role: attr_table, type: row$, code$: 8}, tree$: {role: attr_tree, type: row$, code$: 9}, locked_nested$: {role: attr_memory, type: row$, code$: 10, frozen$: true}, locked_rows$: {role: attr_table, type: row$, code$: 11, frozen$: true}, singleton$: {role: attr_memory, type: singleton$, code$: 12}} satisfies SpecFields<typeof node$>),
            values$: () => ({first$: {ref$: 1, name$: "First", amount$: 13.9, locked$: 7, link$: node$.second$, nested$: {amount$: 4.9}, amounts$: [3.9, null], rows$: [{amount$: 6.9}], tree$: [{amount$: 8.9}], locked_nested$: {amount$: 9.9}, locked_rows$: [{amount$: 10.9}]}, second$: {ref$: 2, name$: "Second", link$: node$.first$}, zero$: {ref$: 0}} satisfies SpecValues<typeof node$>),
        } satisfies MdModelClassSpec<typeof node$>)
    }
    class probe_form$ extends md_form {
        declare counter$: number
        static readonly render_form_$ = () => null
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63404} satisfies SpecStaticValues<typeof probe_form$>), instanceFields$: () => ({counter$: {role: attr_scalar, type: sys_integer, code$: 1}} satisfies SpecFields<typeof probe_form$>)} satisfies MdModelClassSpec<typeof probe_form$>)
    }
    class runtime$ extends md_memory_object {
        static spec_$ = registerType(this, {children$: () => [leaf$, row$, base$, identity$, singleton$, node$, probe_form$], staticFieldValues$: () => ({code$: 63400} satisfies SpecStaticValues<typeof runtime$>)} satisfies MdModelClassSpec<typeof runtime$>)
    }
    initMetadata(runtime$)
    const predefined$ = node$.first$
    const target$ = refTarget$(predefined$)
    if (false) {
        // @ts-expect-error Canonical target fields are publicly readonly.
        predefined$.ref_target_$.amount$ = 1
        // @ts-expect-error Repeating ref_target_$ cannot reopen a mutable target.
        predefined$.ref_target_$.ref_target_$.amount$ = 1
        // @ts-expect-error Canonical target does not expose the object write API.
        predefined$.ref_target_$.write_$()
        // @ts-expect-error Canonical target does not expose the object delete API.
        predefined$.ref_target_$.delete_$()
        const editableCopy$ = predefined$.ref_target_$.copy_object_$()
        editableCopy$.amount$ = 1
    }
    assert$(predefined$.name$ === "First" && predefined$.amount$ === 13 && predefined$.locked$ === 7 && predefined$.predefined_name$ === "first$", "Predefined privileged fill keeps names and scalar normalization")
    assert$(predefined$.link$ === node$.second$ && node$.second$.link$ === predefined$ && Object.is(target$.ref$, predefined$), "Predefined mutual cross-links keep registered canonical identity")
    assert$(predefined$.locked_nested$.amount$ === 9 && predefined$.locked_rows$.firstRow!.amount$ === 10, "Frozen predefined embedded/collection payloads normalize through detached descriptors")
    assert$(predefined$.nested$.amount$ === 4 && [...predefined$.amounts$].map(row$ => row$.value$).join() === "3,0" && [...predefined$.rows$][0].amount$ === 6 && [...predefined$.tree$][0].amount$ === 8, "Predefined nested/list/table/tree payloads use real descriptors")
    const ordinary$ = node$.getRef$("01900000-0000-7000-8000-00000000f7ab")
    const ordinaryTarget$ = refTarget$(ordinary$)
    const beforeEmptyRead$ = JSON.stringify(ordinaryTarget$.toJSON())
    assert$(Object.is(ordinary$.singleton$, singleton$.empty_value_$) && JSON.stringify(ordinaryTarget$.toJSON()) === beforeEmptyRead$, "Canonical embedded singleton empty identity and absent JSON survive read")
    rejectMutation$(() => ordinary$.singleton$.amounts$.addLast({value$: 1}), "Runtime nonpersistent empty child collection remains readonly")
    assert$(identity$.first$.peer$ === identity$.second$ && Object.is(identity$.second$.peer$, identity$.empty_value_$) && singleton$.first$.peer$ === identity$.second$, "Nonpersistent predefined cross-links preserve singleton identities")
    for (const atomic$ of [path<typeof row$>().amount$, sys_timestamp.adjust_value$("2026-10-02T12:34:56.123Z"), new BlobValue$()]) {
        assert$(copyRefOwnedValue$(atomic$, () => true) === atomic$, "Typed path, immutable temporal and Blob values retain exact identity")
    }
    rejectMutation$(() => singleton$.first$.amounts$.clear(), "Runtime nonpersistent predefined child collection remains readonly")
    assert$(ordinary$.amounts$ === ordinary$.amounts$ && ordinary$.nested$ === ordinary$.nested$, "Lazy canonical defaults still materialize with stable identity")
    for (const ref$ of [predefined$, ordinary$, node$.getRef$()]) {
        rejectSet$(ref$.nested$, "amount$", 1, "Canonical embedded field rejects nested write")
        rejectSet$(ref$.nested$.inner$, "amount$", 1, "Canonical lazy embedded child rejects nested write")
        assert$(ref$.nested$.inner$ === ref$.nested$.inner$, "Lazy owned child retains stable identity")
        for (const collection$ of [ref$.amounts$, ref$.rows$, ref$.tree$]) {
            assert$(Object.hasOwn(collection$, STORE_PATH), "Platform collection owns its storage for the bounded cloning protocol")
            const before$ = JSON.stringify(collection$.toJSON())
            const ver$ = collection$.ver, rVer$ = collection$.rVer
            rejectMutation$(() => collection$.clear(), "Canonical collection clear rejects")
            rejectMutation$(() => collection$.addLast(), "Canonical collection append rejects")
            rejectMutation$(() => collection$.addFirst(), "Canonical collection prepend rejects")
            rejectMutation$(() => collection$.insert(0), "Canonical collection insert rejects")
            for (const row$ of collection$.iterate()) {
                rejectMutation$(() => row$.set("amount$", 20), "Canonical row.set rejects")
                rejectMutation$(() => row$.delete(), "Canonical row.delete rejects")
                rejectMutation$(() => row$.move(1), "Canonical row.move rejects")
                rejectMutation$(() => row$.addChild(), "Canonical row.addChild rejects")
                rejectMutation$(() => Reflect.set(row$, "parentRow", row$), "Canonical row.parentRow rejects")
                const node$ = Reflect.get(row$, "node$")
                rejectMutation$(() => collection$.deleteNode(node$), "Canonical Rows.deleteNode rejects")
                rejectMutation$(() => collection$.moveNode(node$, 1), "Canonical Rows.moveNode rejects")
                rejectSet$(row$, "value$" in row$ ? "value$" : "amount$", 20, "Canonical materialized row field rejects")
            }
            assert$(collection$.ver === ver$ && collection$.rVer === rVer$ && JSON.stringify(collection$.toJSON()) === before$, "Every rejected collection mutation preserves values and versions")
        }
    }
    assert$(Object.isFrozen(ordinary$) && Object.isFrozen(ordinaryTarget$) && !Object.isFrozen(ordinaryTarget$[STORE_PATH]), "Canonical shape is frozen and hydration storage stays mutable")
    assert$(node$.zero$ === node$.getRef$() && Object.isFrozen(refTarget$(node$.zero$)[STORE_PATH]), "Persistent empty also published in values retains identity and frozen root storage")
    for (const [label$, ref$] of [["predefined", predefined$], ["ordinary", ordinary$], ["typed empty", node$.getRef$()]] as const) {
        const canonical$ = refTarget$(ref$)
        const before$ = JSON.stringify(canonical$.toJSON())
        for (const [receiverName$, receiver$] of [["Ref", ref$], ["target", canonical$]] as const) {
            for (const [key$, value$] of [["name$", "Changed"], ["amount$", 99], ["amount$", null], ["link$", node$.second$], ["nested$", {amount$: 11}], ["amounts$", [12]], ["rows$", [{amount$: 13}]], ["tree$", [{amount$: 14}]]] as const) {
                rejectSet$(receiver$, key$, value$, `${label$} ${receiverName$} rejects root ${key$} write`)
                assert$(JSON.stringify(canonical$.toJSON()) === before$ && Object.is(canonical$.ref$, ref$), `${label$} ${receiverName$} ${key$} rejection preserves cache and Ref identity`)
            }
            assert$(Reflect.get(receiver$, "write_$") === undefined && Reflect.get(receiver$, "delete_$") === undefined, `${label$} ${receiverName$} hides write/delete`)
            await rejectOperation$(receiver$, persistentObjectWrite$, `${label$} ${receiverName$} borrowed write rejects before transport`)
            await rejectOperation$(receiver$, persistentObjectDelete$, `${label$} ${receiverName$} borrowed delete rejects before transport`)
        }
    }
    const editable$ = node$.adjust_value$({ref$: ordinary$.ref_guid_$, name$: "Editable", amount$: 5})
    assert$(!isReadonlyPersistentReceiver$(editable$) && Object.is(editable$.ref$, ordinary$) && editable$.ref_target_$ === editable$, "Loaded-object materialization is separate from the canonical target")
    assert$(Reflect.set(editable$, "amount$", 7.9) && editable$.amount$ === 7 && ordinary$.amount$ === 0, "Ordinary object setters retain normalization without changing canonical cache")
    assert$(typeof editable$.write_$ === "function" && typeof editable$.delete_$ === "function", "Ordinary object retains write/delete APIs")
    const editableForm$ = new RuntimeForm(probe_form$, {main$: editable$})
    const canonicalForm$ = new RuntimeForm(probe_form$, {main$: ordinaryTarget$})
    try {
        assert$(Reflect.set(editableForm$, "name$", "From form") && editable$.name$ === "From form" && Reflect.get(editableForm$, "name$") === "From form", "Actual RuntimeForm facade edits inherited business fields on separate editable main")
        assert$(Reflect.set(editableForm$, "counter$", 3.9) && Reflect.get(editableForm$, "counter$") === 3 && !("counter$" in editable$[STORE_PATH]), "Actual RuntimeForm keeps own field normalization and separate form storage")
        assert$(Reflect.get(editableForm$, "write_$") === undefined && Reflect.get(editableForm$, "delete_$") === undefined, "Editable RuntimeForm retains its previous persistent API surface")
        rejectSet$(canonicalForm$, "name$", "From canonical form", "Actual RuntimeForm facade cannot write inherited canonical business fields")
        assert$(Reflect.set(canonicalForm$, "counter$", 4.9) && Reflect.get(canonicalForm$, "counter$") === 4 && ordinary$.name$ === "" && !("counter$" in ordinaryTarget$[STORE_PATH]), "Canonical-main form still edits its own ephemeral fields without touching canonical storage")
        assert$(Reflect.get(canonicalForm$, "write_$") === undefined && Reflect.get(canonicalForm$, "delete_$") === undefined, "Canonical-main form facade hides persistent write/delete APIs")
        await rejectOperation$(canonicalForm$, persistentObjectWrite$, "Canonical-main form borrowed write rejects before transport")
        await rejectOperation$(canonicalForm$, persistentObjectDelete$, "Canonical-main form borrowed delete rejects before transport")
    } finally {
        gAllOpenForms.delete(editableForm$)
        gAllOpenForms.delete(canonicalForm$)
    }
    let frozenError$: unknown
    try {Reflect.set(editable$, "locked$", 10)} catch (error$) {frozenError$ = error$}
    assert$(frozenError$ instanceof Error && /not available for modification/.test(frozenError$.message), "Public frozen field descriptor policy remains enforced on editable objects")
    const copy$ = predefined$.copy_object_$()
    assert$(Reflect.set(copy$, "name$", "Copy") && copy$.name$ === "Copy" && predefined$.name$ === "First" && copy$.locked$ === 7 && copy$.link$ === node$.second$, "Canonical copy is editable and preserves frozen values and typed links")
    const alias$ = node$.adjust_value$()
    Reflect.set(alias$, "nested$", {amount$: 31, inner$: {amount$: 32}, link$: predefined$, alignment$: sys_horizontal_align.right$, token$: node$})
    Reflect.set(alias$, "amounts$", [33])
    Reflect.set(alias$, "rows$", [{amount$: 34}])
    Reflect.set(alias$, "tree$", [{amount$: 35, _r: [{amount$: 36}]}])
    Reflect.set(alias$, "singleton$", singleton$.first$)
    let aliasUpdates$ = 0
    ;(alias$.nested$[STORE_PATH] as {owner_item_version_updates_$?: Set<() => void>}).owner_item_version_updates_$ = new Set([() => aliasUpdates$++])
    for (let round$ = 0; round$ < 5; round$++) {
        hydrateRefTargetFields$(ordinary$, ["nested$", "amounts$", "rows$", "tree$", "singleton$"].map(name$ => ({name$, value$: Reflect.get(alias$, name$)})).concat([{name$: "locked_nested$", value$: alias$.nested$}, {name$: "locked_rows$", value$: alias$.rows$}]))
        assert$(ordinary$.nested$ !== alias$.nested$ && ordinary$.rows$ !== alias$.rows$ && ordinary$.tree$ !== alias$.tree$, `Hydration isolates mutable caller aliases ${round$}`)
        assert$(ordinary$.nested$.link$ === predefined$ && ordinary$.nested$.alignment$ === sys_horizontal_align.right$ && ordinary$.nested$.token$ === node$, `Hydration preserves atomic Ref/enum/class identity ${round$}`)
        assert$(ordinary$.singleton$ === singleton$.first$, `Hydration preserves registered nonpersistent singleton identity ${round$}`)
        const rootRow$ = ordinary$.tree$.firstRow!, child$ = rootRow$.children.firstRow!
        assert$(ordinary$.tree$.length === 1 && child$.parentRow === rootRow$ && child$.amount$ === 36 && child$.id === alias$.tree$.firstRow!.children.firstRow!.id, `Tree clone preserves hierarchy, IDs and fields ${round$}`)
        rejectSet$(rootRow$, "amount$", 99, `Hydrated tree root field readonly ${round$}`)
        rejectSet$(child$, "amount$", 99, `Hydrated tree child field readonly ${round$}`)
        rejectSet$(ordinary$.locked_nested$, "amount$", 99, `Hydrated frozen embedded field readonly ${round$}`)
        const ver$ = ordinary$.tree$.ver, rVer$ = ordinary$.tree$.rVer
        rejectMutation$(() => Reflect.set(child$, "parentRow", rootRow$), `Hydrated tree hierarchy readonly ${round$}`)
        rejectMutation$(() => rootRow$.children.clear(), `Lazy child Rows wrapper readonly ${round$}`)
        assert$(ordinary$.tree$.ver === ver$ && ordinary$.tree$.rVer === rVer$, `Hydrated tree rejection preserves versions ${round$}`)
        for (const collection$ of [ordinary$.amounts$, ordinary$.rows$, ordinary$.locked_rows$, ordinary$.tree$]) {
            const before$ = JSON.stringify(collection$.toJSON()), ver$ = collection$.ver, rVer$ = collection$.rVer
            rejectMutation$(() => collection$.clear(), `Hydrated collection clear rejects ${round$}`)
            rejectMutation$(() => collection$.addFirst(), `Hydrated collection prepend rejects ${round$}`)
            rejectMutation$(() => collection$.addLast(), `Hydrated collection append rejects ${round$}`)
            rejectMutation$(() => collection$.insert(0), `Hydrated collection insert rejects ${round$}`)
            for (const row$ of collection$.iterate()) {
                rejectMutation$(() => row$.set("amount$", 90), `Hydrated nested row.set rejects ${round$}`)
                rejectMutation$(() => row$.delete(), `Hydrated nested row.delete rejects ${round$}`)
                rejectMutation$(() => row$.move(1), `Hydrated nested row.move rejects ${round$}`)
                rejectMutation$(() => row$.addChild(), `Hydrated nested row.addChild rejects ${round$}`)
                rejectMutation$(() => Reflect.set(row$, "parentRow", row$), `Hydrated nested row.parentRow rejects ${round$}`)
                rejectMutation$(() => collection$.deleteNode(Reflect.get(row$, "node$")), `Hydrated Rows.deleteNode rejects ${round$}`)
                rejectMutation$(() => collection$.moveNode(Reflect.get(row$, "node$"), 1), `Hydrated Rows.moveNode rejects ${round$}`)
                rejectSet$(row$, "value$" in row$ ? "value$" : "amount$", 90, `Hydrated nested descriptor field rejects ${round$}`)
            }
            assert$(JSON.stringify(collection$.toJSON()) === before$ && collection$.ver === ver$ && collection$.rVer === rVer$, `Hydrated nested mutation matrix preserves cache and versions ${round$}`)
        }
        const editableCopy$ = ordinary$.copy_object_$()
        const beforeAliasUpdates$ = aliasUpdates$
        const oldLockedAmount$ = ordinary$.locked_nested$.amount$
        editableCopy$.nested$.amount$ = 50
        editableCopy$.locked_nested$.amount$ = 51
        editableCopy$.locked_rows$.firstRow!.amount$ = 52
        editableCopy$.locked_rows$.addLast({amount$: 53})
        editableCopy$.tree$.firstRow!.children.firstRow!.amount$ = 54
        editableCopy$.tree$.firstRow!.addChild({amount$: 55})
        editableCopy$.amounts$.firstRow!.value$ = 56
        assert$(ordinary$.locked_nested$.amount$ === oldLockedAmount$ && editableCopy$.locked_nested$ !== ordinary$.locked_nested$ && editableCopy$.locked_rows$ !== ordinary$.locked_rows$ && ordinary$.locked_rows$.length === 1 && ordinary$.tree$.firstRow!.children.length === 1, `Frozen and ordinary nested copies stay independently editable ${round$}`)
        assert$(aliasUpdates$ === beforeAliasUpdates$, `Owned copies do not inherit caller item subscriptions ${round$}`)
        let replacementError$: unknown
        try {Reflect.set(editableCopy$, "locked_nested$", {amount$: 80})} catch (error$) {replacementError$ = error$}
        assert$(replacementError$ instanceof Error && /not available for modification/.test(replacementError$.message) && editableCopy$.locked_nested$.amount$ === 51, `Frozen root-field replacement remains prohibited on the editable copy ${round$}`)
        // Generic local adjustment enforces frozen root-field replacement; test ordinary wire fields here.
        const json$ = editableCopy$.toJSON() as Record<string, unknown>
        let fullJsonError$: unknown
        try {node$.adjust_value$(json$ as MdJsonInstance<node$>)} catch (error$) {fullJsonError$ = error$}
        assert$(fullJsonError$ instanceof Error && /not available for modification/.test(fullJsonError$.message), `Full local JSON adjustment keeps frozen root-field policy ${round$}`)
        delete json$.locked$; delete json$.locked_nested$; delete json$.locked_rows$
        const roundTrip$ = node$.adjust_value$(json$ as MdJsonInstance<node$>)
        roundTrip$.tree$.firstRow!.amount$ = 57
        roundTrip$.rows$.firstRow!.delete()
        assert$(roundTrip$.tree$.firstRow!.amount$ === 57 && roundTrip$.rows$.isEmpty(), `Normal JSON round trip stays editable ${round$}`)
        const canonicalAmount$ = ordinary$.nested$.amount$
        alias$.nested$.amount$ = 100 + round$
        alias$.rows$.firstRow!.amount$ = 34 + round$
        assert$(ordinary$.nested$.amount$ === canonicalAmount$ && alias$.nested$.amount$ === 100 + round$, `Caller alias remains editable and canonical value remains unchanged ${round$}`)
    }
    hydrateRefTargetFields$(ordinary$, [{name$: "name$", value$: "Server"}, {name$: "amount$", value$: 21}, {name$: "version$", value$: 8}])
    assert$(ordinary$.name$ === "Server" && ordinary$.amount$ === 21 && ordinary$.version$ === 8 && Object.is(ordinary$.ref_target_$, ordinaryTarget$), "Explicit hydration updates canonical fields without replacing identity")
    for (let round$ = 0; round$ < 5; round$++) {
        rejectSet$(ordinary$, "amount$", 100, `Hydrated Ref write rejects at round ${round$}`)
        rejectSet$(ordinaryTarget$, "amount$", 100, `Hydrated target write rejects at round ${round$}`)
        hydrateVersionedRefPresentation$(ordinary$, 7, [{name$: "name$", value$: "Stale"}])
        assert$(ordinary$.name$ === "Server" && refKnownVersion$(ordinary$) === 8 && ordinary$.amount$ === 21, `Rejected writes and stale hydration preserve version at round ${round$}`)
        hydrateVersionedRefPresentation$(ordinary$, 8, [{name$: "name$", value$: "Server"}])
        assert$(ordinary$.version$ === 8 && refKnownVersion$(ordinary$) === 8 && node$.getRef$(ordinary$.ref_guid_$) === ordinary$, `Same-version hydration retains stable canonical identity at round ${round$}`)
    }
    hydrateRefTargetFields$(ordinary$, [{name$: "amount$", delete$: true}])
    assert$(ordinary$.amount$ === 0 && ordinary$.version$ === 8, "Privileged hydration deletion restores default without touching version")
    class dba_row$ extends md_memory_object {
        declare amount$: number
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63413} satisfies SpecStaticValues<typeof dba_row$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}} satisfies SpecFields<typeof dba_row$>)} satisfies MdModelClassSpec<typeof dba_row$>)
    }
    class dba_node$ extends md_persistent {
        declare amount$: number
        declare locked$: number
        declare nested$: dba_row$
        declare amounts$: attr_list_wrapper<typeof sys_integer>
        declare rows$: attr_table_wrapper<dba_row$>
        declare tree$: attr_tree_wrapper<dba_row$>
        declare static readonly first$: Ref<dba_node$>
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63411} satisfies SpecStaticValues<typeof dba_node$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, locked$: {role: attr_scalar, type: sys_integer, code$: 2, frozen$: true}, nested$: {role: attr_memory, type: dba_row$, code$: 3}, amounts$: {role: attr_scalar_list, type: sys_integer, code$: 4}, rows$: {role: attr_table, type: dba_row$, code$: 5}, tree$: {role: attr_tree, type: dba_row$, code$: 6}} satisfies SpecFields<typeof dba_node$>), values$: () => ({first$: {ref$: 1, amount$: 4, nested$: {amount$: 5}, amounts$: [6], rows$: [{amount$: 7}], tree$: [{amount$: 8}]}} satisfies SpecValues<typeof dba_node$>)} satisfies MdModelClassSpec<typeof dba_node$>)
    }
    class dba_singleton$ extends md_object_with_empty {
        declare amount$: number
        declare amounts$: attr_list_wrapper<typeof sys_integer>
        declare static readonly first$: dba_singleton$
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63412} satisfies SpecStaticValues<typeof dba_singleton$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, amounts$: {role: attr_scalar_list, type: sys_integer, code$: 2}} satisfies SpecFields<typeof dba_singleton$>), values$: () => ({first$: {amount$: 2, amounts$: [3]}} satisfies SpecValues<typeof dba_singleton$>)} satisfies MdModelClassSpec<typeof dba_singleton$>)
    }
    class dba_root$ extends md_memory_object {
        static spec_$ = registerType(this, {children$: () => [dba_row$, dba_node$, dba_singleton$], staticFieldValues$: () => ({code$: 63410} satisfies SpecStaticValues<typeof dba_root$>)} satisfies MdModelClassSpec<typeof dba_root$>)
    }
    initMetadata(dba_root$, true)
    const dbaRef$ = dba_node$.first$
    const dbaTarget$ = refTarget$(dbaRef$)
    assert$(Object.is(dbaRef$.ref_target_$, dbaTarget$) && !isReadonlyPersistentReceiver$(dbaTarget$), "DBA editable target exposure keeps the actual canonical object")
    assert$(Reflect.set(dbaTarget$, "amount$", 9.9) && Reflect.set(dbaTarget$, "locked$", 2) && dbaRef$.amount$ === 9 && dbaRef$.locked$ === 2, "DBA target retains descriptor editing including frozen-policy override")
    rejectSet$(dbaRef$, "amount$", 20, "DBA Ref receiver still rejects inherited setter write")
    assert$(dbaRef$.amount$ === 9 && typeof dbaTarget$.write_$ === "function" && typeof dbaTarget$.delete_$ === "function", "DBA target retains object APIs and Ref identity")
    rejectSet$(refTarget$(dba_node$.getRef$()), "amount$", 20, "DBA typed-empty target remains noneditable")
    dbaTarget$.nested$.amount$ = 60
    dbaTarget$.amounts$.firstRow!.value$ = 61
    dbaTarget$.rows$.firstRow!.amount$ = 62
    dbaTarget$.rows$.addLast({amount$: 63})
    const dbaChild$ = dbaTarget$.tree$.firstRow!.addChild({amount$: 64})
    dbaChild$.amount$ = 65
    assert$(dbaRef$.nested$.amount$ === 60 && dbaRef$.amounts$.firstRow!.value$ === 61 && dbaRef$.rows$.length === 2 && dbaRef$.tree$.firstRow!.children.firstRow!.amount$ === 65, "Nonempty DBA target keeps nested/list/table/tree editing")
    const dbaEmpty$ = dba_node$.getRef$()
    rejectSet$(dbaEmpty$.nested$, "amount$", 1, "DBA persistent typed-empty nested field rejects")
    rejectMutation$(() => dbaEmpty$.amounts$.addLast({value$: 1}), "DBA persistent typed-empty collection rejects")
    for (const singletonValue$ of [dba_singleton$.first$, dba_singleton$.empty_value_$ as dba_singleton$]) {
        singletonValue$.amount$ = 15
        singletonValue$.amounts$.addLast({value$: 16})
        assert$(singletonValue$.amount$ === 15 && singletonValue$.amounts$.lastRow!.value$ === 16, "DBA nonpersistent predefined/empty preview remains editable")
    }
    return passed$
}
