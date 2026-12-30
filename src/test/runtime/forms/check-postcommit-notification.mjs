import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

/** Execute production write, notification, object-opening and row-request code with controlled async boundaries. */
async function check$() {
    const source$ = (file$) => readFileSync(file$, "utf8")
    const declarations$ = (file$) => parse(source$(file$), {sourceType: "module", plugins: ["typescript", "jsx"]})
        .program.body.map(node$ => node$.declaration ?? node$)
    const function$ = (file$, name$) => {
        const node$ = declarations$(file$).find(node$ => node$.type === "FunctionDeclaration" && node$.id?.name === name$)
        assert(node$, name$)
        return source$(file$).slice(node$.start, node$.end)
    }
    const members$ = (file$, class$, names$) => {
        const node$ = declarations$(file$).find(node$ => node$.type === "ClassDeclaration" && node$.id?.name === class$)
        return names$.map(name$ => {
            const member$ = node$.body.body.find(member$ => (member$.key?.name ?? member$.key?.id?.name) === name$)
            assert(member$, name$)
            return source$(file$).slice(member$.start, member$.end)
        }).join("\n")
    }
    const execute$ = (code$, host$) => vm.runInNewContext(stripTypeScriptTypes(code$), host$)
    const deferred$ = () => {
        let resolve$, reject$
        const promise$ = new Promise((resolve, reject) => {resolve$ = resolve; reject$ = reject})
        return {promise$, resolve$, reject$}
    }
    const flush$ = () => new Promise(resolve$ => setImmediate(resolve$))
    const notificationFile$ = "src/platform/runtime/data-change-notification.ts"
    const writeFile$ = "src/platform/runtime/persistent-runtime-api.ts"
    const viewFile$ = "src/platform/query/dynamic-view-ui.tsx"
    const formFile$ = "src/platform/ui/form/runtime-form.tsx"
    const drainHost$ = {exports: {}, console}
    execute$(`class View$ {${members$(viewFile$, "sys_ui_f_dynamic_view", ["drain_window_$"])}} exports.View$ = View$`, drainHost$)
    const drain$ = new drainHost$.exports.View$(), reads$ = [], drainFailure$ = new Error("continued read failed")
    Object.assign(drain$, {form$: {lifetime_signal_$: new AbortController().signal},
        window_pending_$: {kind$: "refresh"}, search_load_revision_$: 0, acquisition_visible_$: () => true,
        cancel_window_timer_$: () => {}, update_search_additions_$: () => {},
        request_window_$: () => {const read$ = deferred$(); reads$.push(read$); return read$.promise$},
        update_$: () => {
            // A producer may enqueue the next read during the first drain's completion publication.
            if (reads$.length === 1 && !drain$.load_promise_$) drain$.window_pending_$ = {kind$: "refresh"}
        }})
    let drainDone$ = false, drainError$
    const draining$ = drain$.drain_window_$().then(() => {drainDone$ = true}, error$ => {drainError$ = error$})
    reads$[0].resolve$(); await flush$()
    assert.equal(reads$.length, 2, "Queued continuation starts on the same View")
    assert.equal(drainDone$, false, "A drain's promise must include its queued continuation")
    reads$[1].reject$(drainFailure$); await draining$
    assert.equal(drainError$, drainFailure$, "A continued read failure reaches the notification warning boundary")
    assert.equal(drain$.load_state_$, "error")
    console.log("PASS A06 actual View drain: completion-publication race, continuation awaited, failure reaches caller")
    const slow$ = deferred$(), server$ = deferred$(), forms$ = new Set(), events$ = [], errors$ = []
    const savedRef$ = {ref_guid_$: "saved"}, saved$ = {ref$: savedRef$, version$: 2}
    const storage$ = Symbol("editable storage"), emptyRef$ = {ref_guid_$: "type"}
    let object$ = {metadata_$: {empty_value_$: emptyRef$, fields_$: {}}, ref$: emptyRef$, [storage$]: {}, toJSON: () => ({})}
    const host$ = {exports: {}, gAllOpenForms: forms$, console: {error: (...args$) => errors$.push(args$)},
        isReadonlyPersistentReceiver$: () => false, isRef$: value$ => !!value$?.ref_guid_$,
        md_blob: class {}, FormData, STORE_PATH: storage$, crypto, q_persistent_save_api_req: {fields_$: {object_type$: {code$: 1}, data$: {code$: 2}, views$: {code$: 3}, creation_key$: {code$: 4}, characteristics$: {code$: 5}, params$: {code$: 6}, document_write_mode$: {code$: 7}}},
        sys_document_write_mode: {post$: {}, save$: {}, undo$: {}},
        metadataFieldId$: field$ => field$.code$,
        configurationRequestContext$: () => ({}), fetchPost: () => server$.promise$,
        strictSaveObjectResponse$: (_type$, response$) => {if (response$.ok !== 1) throw new Error("write rejected"); return {decoded$: {value$: saved$}, views$: [], messages$: ["committed"]}},
        decodedPatches$: () => saved$, admitRefTargetPatches$: () => events$.push("canonical patched"),
        patchObjectStorage$: () => events$.push("draft patched"), invalidateUI: () => events$.push("invalidated")}
    execute$(`${function$(notificationFile$, "notifyChanged$")}\n${function$(writeFile$, "persistentObjectWrite$")}
        ${function$(writeFile$, "performPersistentObjectWrite$")}
        ${function$(writeFile$, "snapshotWriteParams$")}
        ${function$(writeFile$, "persistentApiEndpoint$")}
        ${function$("src/platform/runtime/app-manager.tsx", "runLongOperation$")}
        class FrozenBase$ {
            constructor(values$) {
                Object.assign(this, values$)
                for (const name$ of ["pending_write$", "creation_key$"]) if (this.metadata_$.fields_$[name$]) {
                    Object.defineProperty(this, name$, {get() {return this[STORE_PATH][name$]}, set(value$) {this[STORE_PATH][name$] = value$}})
                }
                Object.freeze(this)
            }
        }
        class md_persistent extends FrozenBase$ {${members$("src/platform/metadata/metadata.ts", "md_persistent", ["write_state_$", "write_operation_$", "writeOperation_$"])}
            inspectWriteState_$() {return [this.#write_state_$, this.#write_operation_$]}
        }
        Object.defineProperty(md_persistent.prototype, "write_$", {get() {return md_persistent.writeOperation_$(this)}})
        exports.Editable$ = md_persistent;
        exports.write$ = persistentObjectWrite$; exports.notify$ = notifyChanged$; exports.run$ = runLongOperation$`, host$)
    object$ = new host$.exports.Editable$(object$)
    assert(Object.isFrozen(object$), "Private write state must work on the actual frozen public-shell contract")
    assert.deepEqual(Array.from(object$.inspectWriteState_$()), [undefined, undefined], "Construction allocates neither state nor bound write function")
    const canonical$ = new host$.exports.Editable$({metadata_$: object$.metadata_$, ref_guid_$: "canonical"})
    assert.equal(canonical$.write_$, undefined)
    assert.deepEqual(Array.from(canonical$.inspectWriteState_$()), [undefined, undefined], "Canonical Ref getter never allocates write state")
    assert.equal(object$.write_$, object$.write_$, "The first eligible getter allocates one stable function even on a frozen shell")
    const child$ = {notify_changed_$: async () => {events$.push("consumer started"); await slow$.promise$; events$.push("consumer completed")}}
    forms$.add({items$: {first$: child$, duplicate$: child$, parent$: {child_items_$: [child$]}}})
    const manager$ = {long_operations_count$: 0, long_operation_active$: false}
    let result$, writeFailure$
    const operation$ = host$.exports.run$(manager$, () => object$.write_$())
        .then(value$ => {result$ = value$}, error$ => {writeFailure$ = error$})
    await flush$()
    assert.equal(manager$.long_operation_active$, true, "The server write still owns the application lock")
    assert.equal(result$, undefined)
    server$.resolve$({ok: 1})
    await flush$()
    assert.equal(writeFailure$, undefined)
    assert(result$, "Confirmed write must resolve while an interested consumer remains pending")
    assert.equal(manager$.long_operation_active$, false, "A slow View must not extend the application write lock")
    assert.equal(manager$.long_operations_count$, 0)
    assert.deepEqual(events$.slice(0, 2), ["canonical patched", "draft patched"])
    assert.equal(events$.filter(value$ => value$ === "consumer started").length, 1, "Nested/aliased items notify once")
    assert(!events$.includes("consumer completed"))
    assert.equal(result$.messages$[0], "committed")
    let notificationsSettled$ = false
    const consumers$ = result$.notifications_settled_$.then(() => {notificationsSettled$ = true})
    await flush$(); assert.equal(notificationsSettled$, false, "Consumer completion has an explicit independent handle")
    slow$.reject$(new Error("late consumer failure"))
    await operation$; await consumers$; await flush$()
    assert.equal(errors$.length, 1, "Late consumer rejection is handled independently of the successful write")
    forms$.clear()
    host$.fetchPost = async () => ({ok: 0})
    events$.length = 0
    await assert.rejects(object$.write_$(), /write rejected/)
    assert.equal(events$.length, 0, "Rejected writes neither patch nor notify")
    const explicit$ = deferred$()
    forms$.add({items$: {first$: {notify_changed_$: () => explicit$.promise$}}})
    let settled$ = false
    const synchronization$ = host$.exports.notify$(savedRef$).then(() => {settled$ = true})
    await flush$(); assert.equal(settled$, false, "Explicit NotifyChanged remains awaitable")
    explicit$.resolve$(); await synchronization$
    console.log("PASS A06 write: server lock, committed patches/messages, detached slow refresh, handled late failure, no rejected-write notification, explicit synchronization")

    forms$.clear(); events$.length = 0
    const transport$ = deferred$(), creationRequests$ = []
    host$.fetchPost = (_endpoint$, request$) => {creationRequests$.push(structuredClone(request$)); return transport$.promise$}
    const firstWrite$ = object$.write_$()
    await assert.rejects(object$.write_$({document_write_mode$: host$.sys_document_write_mode.post$}), /in progress/)
    assert.equal(object$.write_$({params$: "second submit"}), firstWrite$, "A concurrent submit joins the first operation, including its params")
    assert.equal(creationRequests$.length, 1)
    assert.deepEqual(Object.keys(creationRequests$[0]), ["1","2","3","4"])
    const key$ = creationRequests$[0][4]
    assert.match(key$, /^[0-9a-f-]{36}$/)
    transport$.reject$(Error("Response lost after server commit"))
    await assert.rejects(firstWrite$, /Response lost/); await flush$()
    host$.fetchPost = async (_endpoint$, request$) => {creationRequests$.push(structuredClone(request$)); return {ok: 0}}
    await assert.rejects(object$.write_$(), /write rejected/)
    assert.equal(creationRequests$.at(-1)[4], key$, "An unknown create outcome retains its server deduplication key")
    assert.equal(events$.length, 0, "Lost/rejected responses do not admit client patches")
    host$.fetchPost = async (endpoint$, request$) => {
        assert.equal(endpoint$, "runtime/save_obj")
        creationRequests$.push(structuredClone(request$))
        return {ok: 0}
    }
    for (const code$ of ["save", "post", "undo"]) {
        await assert.rejects(object$.write_$({document_write_mode$: host$.sys_document_write_mode[code$+"$"], params$: false,
            characteristics$: {changes$: []}}), /write rejected/)
        const request$ = creationRequests$.at(-1)
        assert.equal(request$[7], code$)
        assert.equal(request$[6], false)
        assert.deepEqual(request$[5], [])
    }
    for (const params$ of [null, false, true, 0, -1.25, "", "text", [1, null], {source: "UI", load_mode: true}, undefined]) {
        await assert.rejects(object$.write_$({params$}), /write rejected/)
        assert.equal(Object.hasOwn(creationRequests$.at(-1), "6"), params$ !== undefined)
        assert.deepEqual(creationRequests$.at(-1)[6], params$)
    }
    const shared$ = {id: 1}, circular$ = {}; circular$.child = circular$
    await assert.rejects(object$.write_$({params$: [shared$,shared$], characteristics$: {changes$: []}}), /write rejected/)
    assert.deepEqual(creationRequests$.at(-1)[6], [shared$,shared$]); assert.deepEqual(creationRequests$.at(-1)[5], [])
    assert.deepEqual(Object.keys(creationRequests$.at(-1)), ["1","2","3","4","5","6"])
    await assert.rejects(object$.write_$({changes$: []}), /write rejected/)
    assert.deepEqual(Object.keys(creationRequests$.at(-1)), ["1","2","3","4","5"])
    const beforeInvalid$ = creationRequests$.length
    for (const params$ of [circular$, 1n, Symbol("x"), () => {}, NaN, Infinity, {bad: undefined}, [undefined], Array(2), new Map(), new Date()]) {
        await assert.rejects(object$.write_$({params$}), /Save params/)
    }
    assert.equal(creationRequests$.length, beforeInvalid$, "Invalid JSON never reaches transport")
    console.log("PASS save params: all JSON shapes, omission, concurrent submits, legacy characteristics, invalid input before transport")
    const secondObject$ = new host$.exports.Editable$({...object$, [storage$]: {}})
    await assert.rejects(secondObject$.write_$(), /write rejected/)
    assert.notEqual(creationRequests$.at(-1)[4], key$, "A different editable instance has its own creation identity")
    const updateObject$ = new host$.exports.Editable$({...object$, ref$: savedRef$, [storage$]: {}})
    host$.fetchPost = async (_endpoint$, request$) => {assert.equal(request$[4], null, "An update never carries a creation key"); return {ok: 1}}
    host$.strictSaveObjectResponse$ = () => ({decoded$: {value$: {ref$: {ref_guid_$: "unrelated"}}}, views$: [], messages$: []})
    await assert.rejects(updateObject$.write_$(), /reference does not match/)
    assert.equal(events$.length, 0, "A response for another object is rejected before canonical admission or editable mutation")
    for (const failure$ of [false, true]) for (const [businessPending$, businessKey$] of [["", ""], ["business value", "customer-defined-field"], ["", "9ac1bb6f-31c0-4d5f-83bd-e0049420a691"]]) {
        const domain$ = {pending_write$: businessPending$, creation_key$: businessKey$}
        const field$ = (name$, code$) => ({name$, code$, value_type$: {}})
        const candidate$ = new host$.exports.Editable$({
            metadata_$: {empty_value_$: emptyRef$, fields_$: {pending_write$: field$("pending_write$", 9), creation_key$: field$("creation_key$", 10)}},
            ref$: emptyRef$, [storage$]: domain$,
            toJSON() {return {9: this.pending_write$, 10: this.creation_key$}},
        })
        assert(Object.isFrozen(candidate$))
        const response$ = deferred$(), requests$ = []
        host$.fetchPost = (_endpoint$, request$) => {requests$.push(structuredClone(request$)); return response$.promise$}
        host$.strictSaveObjectResponse$ = () => ({decoded$: {value$: saved$}, views$: [], messages$: []})
        const first$ = candidate$.write_$()
        assert(first$ instanceof Promise || typeof first$?.then === "function")
        assert.equal(candidate$.write_$(), first$)
        assert.equal(requests$.length, 1, "A business pending_write$ never suppresses transport")
        assert.equal(requests$[0][2][9], businessPending$); assert.equal(requests$[0][2][10], businessKey$)
        assert.match(requests$[0][4], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
        assert.notEqual(requests$[0][4], businessKey$, "Business creation_key$ is separate from the protocol key")
        candidate$.pending_write$ = "later unsaved value"
        assert.equal(candidate$.write_$(), first$, "A concurrent changed snapshot still joins the earlier write")
        if (failure$) {response$.reject$(new Error("Transport failure")); await assert.rejects(first$, /Transport failure/)}
        else {response$.resolve$({ok: 1}); await first$}
        await flush$()
        assert.equal(candidate$.pending_write$, "later unsaved value")
        assert.equal(candidate$.creation_key$, businessKey$)
        assert(Object.hasOwn(domain$, "pending_write$")); assert(Object.hasOwn(domain$, "creation_key$"))
        host$.fetchPost = async (_endpoint$, request$) => {requests$.push(structuredClone(request$)); throw new Error("Retry failure")}
        await assert.rejects(candidate$.write_$(), /Retry failure/)
        assert.equal(requests$.at(-1)[4], requests$[0][4], "A failed request keeps its instance-owned creation key")
    }
    console.log("PASS A14 actual write: concurrent Promise/request coalescing, stable key after lost response, separate instance key, update null key and mismatched response refusal before patches")
    console.log("PASS V01 actual persistent constructor/write: nonempty/empty business fields remain separate from Promise/key on success, failure and changed coalesced snapshots")

    class Persistent$ {}
    const record$ = Object.assign(new Persistent$(), {ref$: savedRef$})
    const viewFrame$ = (secondary$ = false) => {
        const close$ = deferred$(), requests$ = [], owner$ = {Form$: {}, lifetime_signal_$: {aborted: false}, request_row_$: (...args$) => requests$.push(args$)}
        const mainTable$ = {}
        const item$ = {form$: owner$, data_path$: {main_table$: mainTable$}, update_on_data_change$: "auto", notify_writing_new_$: () => {}}
        owner$.main_field_$ = secondary$ ? {} : item$
        let parameters$
        const viewHost$ = {exports: {}, md_persistent: Persistent$, md_catalog: class Catalog$ extends Persistent$ {}, isRef$: host$.isRef$,
            md_document: class Document$ extends Persistent$ {},
            ui_enum_update_on_data_change: {dont_update$: "manual"}, ui_enum_form_window_open_lock_mode: {lock_owner$: 1}, ui_enum_form_view_mode: {floating$: 1},
            persistentObjectForm$: () => ({form$: {open_$: value$ => {parameters$ = value$; return close$.promise$}},
                manager$: {run_long_operation_$: operation$ => operation$()}})}
        execute$(`${function$("src/platform/ui/form/standard-object-actions.ts", "persistentEditorParameters$")}\n${function$(viewFile$, "openPersistentObjectForm$")}\nexports.open$ = openPersistentObjectForm$`, viewHost$)
        const opened$ = viewHost$.exports.open$(item$, mainTable$, record$)
        return {opened$, close$, requests$, owner$, item$, parameters$: () => parameters$}
    }
    const accepted$ = viewFrame$()
    let editorWrite$
    record$.write_$ = (options$, source$) => {editorWrite$ = [structuredClone(options$), source$]; return true}
    await accepted$.parameters$().before_accept$(record$, {}, {params$: ["from list"]})
    assert.deepEqual(editorWrite$, [{params$: ["from list"], characteristics$: undefined}, "form"])
    await flush$(); assert.equal(accepted$.requests$.length, 0, "Save without closing does not start OK positioning")
    accepted$.close$.resolve$(record$); await accepted$.opened$
    assert.equal(accepted$.requests$.length, 1)
    assert.equal(accepted$.requests$[0][0].row$, savedRef$)
    assert.equal(accepted$.requests$[0][1], true, "OK identifies a committed saved-row request")
    for (const mode$ of ["cancel", "closed owner", "secondary View", "DontUpdate"]) {
        const frame$ = viewFrame$(mode$ === "secondary View")
        if (mode$ === "closed owner") frame$.owner$.lifetime_signal_$.aborted = true
        if (mode$ === "DontUpdate") frame$.item$.update_on_data_change$ = "manual"
        frame$.close$.resolve$(mode$ === "cancel" ? undefined : record$); await frame$.opened$
        assert.equal(frame$.requests$.length, 0, mode$)
    }
    console.log("PASS A06 OK: saved main-row request after close, no request on cancel/Save/closed owner/secondary View/DontUpdate")

    const rowForms$ = new Set(), warnings$ = []
    class View$ {}
    const rowHost$ = {exports: {}, md_dynamic_view: View$, gAllOpenForms: rowForms$,
        ui_enum_question_dialog_mode: {ok$: 1}, ui_enum_form_window_open_lock_mode: {lock_owner$: 1}, ui_enum_form_view_mode: {floating$: 1},
        doQueryBox$: async (...args$) => warnings$.push({text$: args$[0], title$: args$[4], owner$: args$[6].owner$})}
    execute$(`class Form$ {${members$(formFile$, "RuntimeForm", ["row_state_$", "request_row_$", "has_row_target_$", "apply_requested_row_$"])}}
        exports.Form$ = Form$`, rowHost$)
    const rowFrame$ = () => {
        const form$ = new rowHost$.exports.Form$(), calls$ = []
        form$.main_field_$ = {data_path$: new View$()}
        form$.row_state_$.items_ready$ = true
        form$.row_state_$.controller$ = {apply$: () => {const call$ = deferred$(); calls$.push(call$); return call$.promise$}}
        form$.publish_row_url_$ = () => {}
        rowForms$.add(form$)
        return {form$, calls$}
    }
    const missing$ = rowFrame$()
    missing$.form$.request_row_$({row$: savedRef$}, true)
    assert.equal(warnings$.length, 0, "Warn only after authoritative seek completion")
    missing$.calls$[0].resolve$(false); await flush$()
    assert.equal(warnings$.length, 1); assert.equal(warnings$[0].title$, "Saved row unavailable")
    assert.match(warnings$[0].text$, /object was saved/); assert.equal(warnings$[0].owner$, missing$.form$)
    assert.equal(missing$.form$.row_state_$.request$, undefined)
    const found$ = rowFrame$(); found$.form$.request_row_$({row$: savedRef$}, true)
    found$.calls$[0].resolve$(true); await flush$(); assert.equal(warnings$.length, 1)
    const closed$ = rowFrame$(); closed$.form$.request_row_$({row$: savedRef$}, true)
    rowForms$.delete(closed$.form$); closed$.calls$[0].resolve$(false); await flush$(); assert.equal(warnings$.length, 1)
    const superseded$ = rowFrame$(); superseded$.form$.request_row_$({row$: savedRef$}, true)
    superseded$.form$.request_row_$({row$: "newer"})
    superseded$.calls$[0].resolve$(false); superseded$.calls$[1].resolve$(true)
    await flush$(); assert.equal(warnings$.length, 1, "Superseded saved-row results must not warn")
    const failure$ = rowFrame$(); failure$.form$.request_row_$({row$: savedRef$}, true)
    failure$.calls$[0].reject$(new Error("read failed")); await flush$()
    assert.equal(warnings$.length, 2); assert.equal(warnings$[1].title$, "Saved row update warning")
    assert.match(warnings$[1].text$, /object was saved/); assert.match(warnings$[1].text$, /Use Refresh to retry/)
    const ordinary$ = rowFrame$(); ordinary$.form$.request_row_$({row$: "route"})
    ordinary$.calls$[0].resolve$(false); await flush$(); assert.equal(warnings$[2].title$, "Row unavailable")
    console.log("PASS A06 row warnings: missing/found, committed read failure, closed/superseded requests, ordinary route warning preserved")

    const branchHost$ = {exports: {}, md_persistent: Persistent$, isRef$: value$ => !!value$?.ref_guid_$,
        getRef$: (type$, guid$) => ({metadata_$: type$, ref_guid_$: guid$}), strictPersistentGuidForType$: () => {},
        ui_enum_update_on_data_change: {dont_update$: "off"}}
    execute$(`class BranchView$ {${members$(viewFile$, "sys_ui_f_dynamic_view",
        ["queue_branch_reconciliation_$", "notify_changed_$", "notify_writing_new_$", "apply_opening_row_$"])}} exports.BranchView$ = BranchView$`, branchHost$)
    class HierarchicalCatalog$ extends Persistent$ {}
    const childRef$ = {metadata_$: HierarchicalCatalog$, ref_guid_$: "child"}
    const rootRow$ = {ref$: {ref_guid_$: "parent"}}, childRow$ = {ref$: childRef$}
    for (const visible$ of [true, false]) {
        const view$ = new branchHost$.exports.BranchView$(), calls$ = [], startWarnings$ = warnings$.length
        Object.assign(view$, {
            data_path$: {main_table$: HierarchicalCatalog$}, branch_tree_$: {}, load_state_$: "ready",
            acquisition_allowed_$: () => true, cached_row_by_guid_$: () => undefined,
            current_row$: rootRow$, current_key_$: () => view$.current_row$?.ref$.ref_guid_$,
            window_row_id_$: () => 0, source_$: {getById: () => rootRow$}, update_$: () => {},
            async reconcile_branch_change_$(_ref$, select$ = false) {
                const gate$ = deferred$()
                calls$.push({select$, gate$})
                await gate$.promise$
                if (select$) view$.current_row$ = visible$ ? childRow$ : undefined
            },
        })
        const {form$} = rowFrame$()
        form$.row_state_$.controller$ = {apply$: (...args$) => view$.apply_opening_row_$(...args$)}
        const notification$ = view$.notify_changed_$(childRef$)
        await flush$()
        view$.notify_writing_new_$(childRef$)
        form$.request_row_$({row$: childRef$}, true)
        await flush$()
        assert.deepEqual(calls$.map(call$ => call$.select$), [false], "The OK seek waits for the active branch notification")
        calls$[0].gate$.resolve$(); await notification$; await flush$()
        assert.deepEqual(calls$.map(call$ => call$.select$), [false, true], "Only the new-row positioning is running")
        calls$[1].gate$.resolve$(); await flush$()
        assert.deepEqual(calls$.map(call$ => call$.select$), [false, true, true])
        assert.equal(warnings$.length, startWarnings$, "The saved-row verdict waits for its own focus result")
        calls$[2].gate$.resolve$(); await flush$()
        assert.equal(view$.current_row$, visible$ ? childRow$ : rootRow$)
        assert.equal(warnings$.length, startWarnings$ + Number(!visible$))
        if (!visible$) assert.equal(warnings$.at(-1).title$, "Saved row unavailable")
    }
    console.log("PASS P-010: postcommit branch refresh, new-row positioning and OK seek select the visible child and warn for a filtered child")
}
await check$()
