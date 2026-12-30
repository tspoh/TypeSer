import {matchesShortcut$} from "../../../platform/ui/common/shortcut.ts"
import {stopEvent$} from "../../../platform/core/utils.ts"
import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"
import {transformWithOxc} from "vite"

async function check$() {
    const treeSource$ = fs.readFileSync("src/platform/metadata/impl-tree.ts", "utf8")
        .replace(/^import .*$/gm, "").replace(/^export /gm, "")
    const host$ = {
        attr_field: class {}, md_root: class {}, STORE_PATH: Symbol("store"), __IS_DEV__: false,
        assign: Object.assign, createNullObjectIfUndefined: () => Object.create(null),
        createObject: Object.create, defineProperty: Object.defineProperty,
        getOwnPropertyDescriptor: Object.getOwnPropertyDescriptor, getPrototypeOf: Object.getPrototypeOf,
        hasOwn: Object.hasOwn, Object_prototype: Object.prototype, setPrototypeOf: Object.setPrototypeOf,
        assertMdJsonModeAvailable$: mode$ => assert.ok(mode$ == null || mode$ === "0"),
        isMdTsSourceMode$: () => false, requireMdTsSourceContext$: () => {throw Error("Unexpected TS serialization")}, exports: {},
    }
    vm.runInNewContext(stripTypeScriptTypes(`${treeSource$}\nexports.Tree = Tree`), host$)
    const Tree$ = host$.exports.Tree
    const tree$ = new Tree$([{node$: 7}, {node$: 8, _r: [{node$: 9}]}])
    const [live$, removed$] = tree$.toArray(), removedChild$ = removed$.children.firstRow
    assert.equal(live$.node$, 7)
    assert.equal(tree$.getById(live$.id), live$)
    const retainedChildren$ = removed$.children
    assert.equal(removed$.delete(), 1)
    const version$ = tree$.ver
    assert.throws(() => {live$.parentRow = removed$}, /deleted tree row/)
    assert.throws(() => {removed$.parentRow = live$}, /deleted tree row/)
    assert.throws(() => {removedChild$.parentRow = live$}, /deleted tree row/)
    assert.throws(() => removed$.addChild({node$: 10}), /deleted tree row/)
    assert.throws(() => retainedChildren$.insert(0, {node$: 11}), /deleted tree row/)
    assert.equal(tree$.ver, version$, "Rejected mutation must not change tree revisions")
    assert.equal(tree$.getById(live$.id), live$)
    assert.equal(tree$.getById(removed$.id), undefined)
    assert.equal(removed$.delete(), 0)
    assert.equal(removedChild$.delete(), 0)
    assert.equal(removedChild$.move(1), 0)
    assert.equal(JSON.stringify(tree$.toJSON()), '[{"node$":7}]')
    const parent$ = tree$.addLast({node$: 12})
    live$.parentRow = parent$
    assert.equal(live$.parentRow, parent$)
    assert.equal(live$.depth, 1)
    assert.equal(tree$.getById(live$.id), live$)
    const copy$ = tree$.copy_owned_collection_$(value$ => value$)
    assert.equal(JSON.stringify(copy$.toJSON()), '[{"node$":12,"_r":[{"node$":7}]}]')
    copy$.firstRow.children.firstRow.node$ = 13
    assert.equal(live$.node$, 7)
    class DescriptorRow$ {get node$() {return 17}}
    const descriptorTree$ = new Tree$([{node$: 99}], () => new DescriptorRow$())
    assert.equal(descriptorTree$.firstRow.node$, 17, "Business prototype accessor must not be shadowed by storage")
    assert.equal(descriptorTree$.getById(descriptorTree$.firstRow.id), descriptorTree$.firstRow)
    console.log("PASS D07/D08 actual Tree: deleted source/destination/children, stable revisions, valid reparent, node$ data/accessor/copy/JSON")

    {
        const searchSource$ = fs.readFileSync("src/platform/ui/tree/tree-search.ts", "utf8")
            .replace(/^import type .*$/gm, "").replace(/^export /gm, "")
        vm.runInNewContext((await transformWithOxc(searchSource$ + "\nexports.Search = TreeSearchRows$", "fixture.ts")).code, host$)
        const source$ = new Tree$([{label$: "Root", _r: [
            {label$: "Unrelated"},
            {label$: "Items", _r: [{label$: "Item A"}, {label$: "Other", _r: [{label$: "Detail"}]}]},
            {label$: "Group", _r: [{label$: "Item B"}]},
        ]}])
        const text$ = row$ => row$.label$
        const version$ = source$.ver
        const search$ = new host$.exports.Search(source$, "item", text$)
        const labels$ = () => Array.from(search$.rows$, text$)
        assert.deepEqual(labels$(), ["Root", "Items", "Item A", "Group", "Item B"])
        for (const [index$, row$] of search$.rows$.entries()) {
            assert.equal(source$.getById(row$.id), row$)
            assert.equal(search$.indices$.get(row$.id), index$)
            assert.equal(search$.matches$.has(row$.id), row$.label$.startsWith("Item"))
        }
        const folder$ = search$.rows$[1]
        search$.toggle$(folder$)
        assert.deepEqual(labels$(), ["Root", "Items", "Group", "Item B"])
        search$.toggle$(folder$)
        assert.deepEqual(labels$(), ["Root", "Items", "Item A", "Other", "Group", "Item B"])
        search$.toggle$(search$.rows$[3])
        assert.ok(labels$().includes("Detail"))
        assert.equal(source$.ver, version$)
        assert.equal(new host$.exports.Search(source$, "absent", text$).rows$.length, 0)
        console.log("PASS local tree search: matching branches in source order, shared ancestors, stable row identities and manual expansion")
    }

    const formSource$ = fs.readFileSync("src/platform/ui/form/runtime-form.tsx", "utf8")
    const ast$ = parse(formSource$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const formClass$ = ast$.program.body.find(node$ => node$.declaration?.id?.name === "RuntimeForm" && node$.declaration.type === "ClassDeclaration").declaration
    {
        const names$ = ["fill_check_input_items_$", "fill_check_item_path_$"]
        const members$ = formClass$.body.body.filter(node$ => names$.includes(node$.key?.name))
        class Input$ {}
        class CustomInput$ extends Input$ {}
        const host$ = {exports: {}, sys_ui_f_field_input: Input$}
        vm.runInNewContext(stripTypeScriptTypes(`class Subject$ {${members$.map(node$ => formSource$.slice(node$.start, node$.end)).join("\n")}}; exports.Subject$ = Subject$`), host$)
        const field$ = (path$, metadata_$ = Input$) => ({metadata_$, bound_path_$: () => path$})
        const description$ = field$(["main$", "description$"])
        const nested$ = field$(["main$", "address$", "city$"], CustomInput$)
        const form$ = new host$.exports.Subject$()
        form$.Form$ = {child_items_$: [description$, {child_items_$: [nested$,
            {child_items_$: [field$(["row$", "item$"]), field$(["row$", "quantity$"])]}]}]}
        assert.deepEqual(Array.from(form$.fill_check_input_items_$()), [description$, nested$],
            "Parent fill check includes concrete form inputs, not table-column row templates")
        const rowItem$ = field$(["main$", "item$"]), rowQuantity$ = field$(["main$", "quantity$"])
        form$.Form$ = {child_items_$: [rowItem$, rowQuantity$]}
        assert.deepEqual(Array.from(form$.fill_check_input_items_$()), [rowItem$, rowQuantity$],
            "The opened row editor retains its own concrete required inputs")
        console.log("PASS fill-check scope: nested form inputs, row templates excluded, row-editor inputs retained")
    }
    const names$ = ["lifetime_$", "lifetime_signal_$", "pending_input_departures_$", "track_input_departure_$", "finish_input_validation_$",
        "write_capability_$", "check_filling_$", "modified$", "submit_$", "save_$", "accept_$"]
    const methods$ = formClass$.body.body.filter(node$ => names$.includes(node$.key?.name))
    assert.equal(methods$.length, names$.length + 1, "Includes the real modified getter and setter")
    const forms$ = new Set(), messages$ = []
    const context$ = {exports: {}, AbortController, md_persistent: class {}, gAllOpenForms: forms$, invalidateUI() {},
        doQueryBox$: async (...args$) => {messages$.push(args$)},
        ui_enum_question_dialog_mode: {ok$: 1}, ui_enum_form_window_open_lock_mode: {lock_owner$: 1}, ui_enum_form_view_mode: {floating$: 1}}
    const interactionSource$ = fs.readFileSync("src/platform/ui/common/scalar-input-interaction.ts", "utf8")
    const wait$ = parse(interactionSource$, {sourceType: "module", plugins: ["typescript"]}).program.body
        .find(node$ => node$.declaration?.id?.name === "awaitUiInteraction$")
    vm.runInNewContext(stripTypeScriptTypes(`${interactionSource$.slice(wait$.declaration.start, wait$.end)}
        class Subject$ {${methods$.map(node$ => formSource$.slice(node$.start, node$.end)).join("\n")}}; exports.Subject$ = Subject$`), context$)
    const create$ = (auto$ = false) => {
        const form$ = new context$.exports.Subject$()
        Object.assign(form$, {layout_states_$: {modified$: true}, fill_check_state_$: {}, parameters$: {main$: {}},
            Form$: {auto_fill_check$: auto$}, notify_modified_tree_$() {}, show_operation_messages_$() {},
            run_fill_check_$: async () => true, close$: () => {throw Error("Unexpected close")}})
        forms$.add(form$)
        return form$
    }
    for (const close$ of [false, true]) {
        const form$ = create$(); let release$
        form$.parameters$.before_accept$ = () => new Promise(resolve$ => {release$ = resolve$})
        const request$ = close$ ? form$.accept_$() : form$.save_$()
        await Promise.resolve()
        assert.equal(form$.save_$(), request$, "Deduplicate pending submissions")
        form$.modified$ = true
        release$(true)
        assert.equal(await request$, false)
        assert.equal(form$.modified$, true, "Newer dirty revision must survive successful callback")
    }
    for (const abort$ of [false, true]) {
        const form$ = create$(); let release$
        form$.parameters$.before_accept$ = () => new Promise(resolve$ => {release$ = resolve$})
        const request$ = form$.save_$(); await Promise.resolve()
        if (abort$) form$.lifetime_$.controller$.abort(); else forms$.delete(form$)
        release$(true); assert.equal(await request$, false); assert.equal(form$.modified$, true)
    }
    for (const auto$ of [false, true]) {
        const form$ = create$(auto$); let release$, writes$ = 0
        if (auto$) form$.check_filling_$ = () => new Promise(resolve$ => {release$ = resolve$})
        else form$.layout_states_$.active_item$ = {try_deactivate_$: () => new Promise(resolve$ => {release$ = resolve$})}
        form$.parameters$.before_accept$ = () => {writes$++; return true}
        const request$ = form$.save_$(); forms$.delete(form$); release$(true)
        assert.equal(await request$, false); assert.equal(writes$, 0); assert.equal(form$.modified$, true)
    }
    const clean$ = create$(); let closes$ = 0
    clean$.parameters$.before_accept$ = () => true
    clean$.close$ = () => {closes$++; return true}
    assert.equal(await clean$.accept_$(), true); assert.equal(clean$.modified$, false); assert.equal(closes$, 1)
    const refused$ = create$(); refused$.parameters$.before_accept$ = () => false
    assert.equal(await refused$.save_$(), false); assert.equal(refused$.modified$, true)
    const failure$ = create$(); failure$.parameters$.before_accept$ = () => {throw Error("Expected save failure")}
    assert.equal(await failure$.save_$(), false); assert.equal(failure$.modified$, true); assert.equal(messages$.length, 1)
    console.log("PASS D02 actual submit/modified: concurrent edits, deduplication, closed/aborted lifetimes at validation and write, normal success/refusal/error")

    {
        const source$ = fs.readFileSync("src/platform/ui/field/field-input/FieldInputJSX.tsx", "utf8")
        const component$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
            .find(node$ => node$.declaration?.id?.name === "FieldInputJSX").declaration
        const methods$ = ["clearEditText$", "editTextChange$", "inputBlur$", "inputKeyDown$", "commitDraft$", "finishDraftCommit$"]
        const bodies$ = component$.body.body.filter(node$ => methods$.includes(node$.id?.name))
        assert.equal(bodies$.length, methods$.length)
        const deactivate$ = component$.body.body.find(node$ => node$.expression?.left?.object?.name === "runtimeItem$" &&
            node$.expression?.left?.property?.name === "try_deactivate_$")
        const mount$ = component$.body.body.find(node$ => node$.expression?.callee?.name === "useLayoutEffect" &&
            source$.slice(node$.start, node$.end).includes("scalarMounted$.current = false"))
        const code$ = stripTypeScriptTypes(`
            ${[...bodies$, deactivate$].map(node$ => source$.slice(node$.start, node$.end)).join("\n")}
            const unmount$ = (${source$.slice(mount$.expression.arguments[0].start, mount$.expression.arguments[0].end)})();
            exports.editor$ = {editTextChange$, inputBlur$, inputKeyDown$, unmount$}
        `)
        const makeInput$ = (auto$, leaveFocus$ = true) => {
            const form$ = create$(auto$)
            const field$ = {data_path$: 0.5}, input$ = {isConnected: true}, nextInput$ = {}
            const item$ = {form$: form$, elementRef$: {current: input$}}, nextItem$ = {try_deactivate_$: () => true}
            const timers$ = [], writes$ = [], checked$ = []
            form$.layout_states_$.active_item$ = item$
            form$.field_enter_$ = () => false
            form$.clear_fill_check_messages_for_item_$ = () => {}
            form$.run_fill_check_$ = () => { checked$.push(field$.data_path$); return true }
            form$.parameters$.before_accept$ = () => { writes$.push(field$.data_path$); return true }
            form$.close$ = () => forms$.delete(form$)
            const state$ = {}, store$ = {}
            const context$ = {exports: {}, Promise, matchesShortcut$, stopEvent$, openShortcut$: {key$: "F4", shift$: true}, selectShortcut$: {key$: "F4"},
                cell$: undefined, warning$: undefined, pendingEdit$: {}, offerIncompleteChoice$: () => false, item$: field$, itemStore$: store$, runtimeItem$: item$, runtimeProps$: state$,
                scalarMounted$: {current: true}, scalarRegistration$: {}, choiceFooterRef$: {}, referenceDialogRevision$: {current: 0}, pointerGesture$: {}, suggestions$: {current: {}},
                textEditingAllowed$: true, inputProcessing$: false, password$: false, mask$: "", stringMaxLength$: 0, stringType$: undefined,
                characteristicValue$: true, numberType$: {adjust_value$: text$ => Number(text$)}, temporalType$: undefined,
                listChoiceMode$: false, unionEmpty$: false, serverChoice$: false, dropListAvailable$: false, choiceRows$: [], selectionRequired$: false, multiLine$: false,
                document: {activeElement: leaveFocus$ ? nextInput$ : input$}, setTimeout: callback$ => timers$.push(callback$),
                rerenderItem$() {}, logPendingStandardProcessing$() {},
                notifyChange$(changed$) {
                    assert.equal(state$.state_edit_text$, undefined, "on_change observes a completed edit")
                    if (changed$) form$.modified$ = true
                },
                openValidationMessage$(message$) { state$.state_validation_error$ = message$ ?? "invalid" },
                showChoiceValidation$() { state$.state_validation_error$ = "choose an option" },
            }
            vm.runInNewContext(code$, context$)
            const {editTextChange$, inputBlur$, inputKeyDown$, unmount$} = context$.exports.editor$
            const key$ = name$ => inputKeyDown$({key: name$, nativeEvent: {}, preventDefault() {}, stopPropagation() {}})
            const enter$ = text$ => editTextChange$(text$)
            const blur$ = (tab$ = true) => {
                if (tab$) key$("Tab")
                inputBlur$({currentTarget: input$})
                if (leaveFocus$) form$.layout_states_$.active_item$ = nextItem$
            }
            return {form$, field$, store$, timers$, writes$, checked$, enter$, blur$, key$, unmount$}
        }
        for (const auto$ of [false, true]) for (const route$ of ["Tab → Save", "blur → mouse OK", "focused mouse OK"]) {
            const test$ = makeInput$(auto$, route$ === "Tab → Save")
            test$.enter$("0.750")
            if (route$ !== "focused mouse OK") test$.blur$(route$ === "Tab → Save")
            assert.equal(test$.field$.data_path$, 0.5, "Only the editor text changes before validation")
            assert.equal(await (route$ === "Tab → Save" ? test$.form$.save_$() : test$.form$.accept_$()), true, route$)
            assert.deepEqual(test$.writes$, [0.75], route$)
            assert.deepEqual(test$.checked$, auto$ ? [0.75] : [], "Fill checking reads the typed last input")
            for (const run$ of test$.timers$) run$()
        }
        for (const blurStartsValidation$ of [false, true]) {
            const test$ = makeInput$(true)
            let release$, attempts$ = 0
            test$.store$.on_text_edit_end$ = () => { attempts$++; return new Promise(resolve$ => { release$ = resolve$ }) }
            test$.enter$("0.000"); test$.blur$()
            if (blurStartsValidation$) test$.timers$.shift()()
            const saving$ = test$.form$.save_$()
            if (!blurStartsValidation$) test$.timers$.shift()()
            assert.equal(attempts$, 1, "Blur and Save share pending validation")
            assert.deepEqual(test$.writes$, [])
            assert.deepEqual(test$.checked$, [])
            release$()
            assert.equal(await saving$, true)
            assert.deepEqual(test$.writes$, [0], "Zero is a typed edit")
        }
        {
            const test$ = makeInput$(false)
            test$.store$.on_text_edit_end$ = async event$ => { event$.standard_processing$ = false }
            test$.enter$("invalid"); test$.blur$()
            for (const attempt$ of [test$.form$.save_$, test$.form$.accept_$]) assert.equal(await attempt$(), false)
            assert.deepEqual(test$.writes$, [], "Repeated submissions cannot bypass a refused departed edit")
            test$.key$("Escape")
            test$.key$("Escape")
            assert.equal(await test$.form$.save_$(), true)
            assert.deepEqual(test$.writes$, [0.5], "Escape discards the pending text")
        }
        {
            const test$ = makeInput$(false)
            let release$
            test$.store$.on_text_edit_end$ = () => new Promise(resolve$ => { release$ = resolve$ })
            test$.enter$("0.750"); test$.blur$()
            const saving$ = test$.form$.save_$()
            test$.unmount$()
            assert.equal(await saving$, true, "Unmount releases validation for the discarded field")
            release$()
            await Promise.resolve()
            assert.deepEqual(test$.writes$, [0.5])
            assert.equal(test$.field$.data_path$, 0.5, "A removed editor cannot apply a late result")
        }
        console.log("PASS actual FieldInput blur/Tab and RuntimeForm Save/OK: ordered validation and fill check, immediate mouse OK, shared async validation, zero, repeated veto, Escape and unmount")
    }

    {
        // Always run the D02 data-loss regression in the main suite.
        // Actual submit + write + storage patch bodies; only HTTP/decode/canonical admission are fixture boundaries.
        const writeSource$ = fs.readFileSync("src/platform/runtime/persistent-runtime-api.ts", "utf8")
        const writeAst$ = parse(writeSource$, {sourceType: "module", plugins: ["typescript"]})
        const writeNames$ = ["persistentObjectWrite$", "performPersistentObjectWrite$", "persistentApiEndpoint$", "snapshotWriteParams$", "decodedPatches$", "patchObjectStorage$"]
        const writeBodies$ = writeAst$.program.body.map(node$ => node$.declaration ?? node$)
            .filter(node$ => node$.type === "FunctionDeclaration" && writeNames$.includes(node$.id.name))
        assert.equal(writeBodies$.length, writeNames$.length)
        const blobSource$ = fs.readFileSync("src/platform/runtime/impl-blob.ts", "utf8")
        const blobClass$ = parse(blobSource$, {sourceType: "module", plugins: ["typescript"]}).program.body
            .map(node$ => node$.declaration ?? node$).find(node$ => node$.type === "ClassDeclaration" && node$.id.name === "BlobValue$")
        const storage$ = Symbol("write storage"), savedRef$ = {ref_guid_$: "01900000-0000-7000-8000-00000000002a"}
        const editorSource$ = fs.readFileSync("src/platform/ui/form/standard-object-actions.ts", "utf8")
        const editor$ = parse(editorSource$, {sourceType: "module", plugins: ["typescript"]}).program.body
            .find(node$ => node$.declaration?.id?.name === "persistentEditorParameters$").declaration
        let releaseWrite$, sent$, requestWire$, endpoint$, canonical$, admissions$ = 0
        function receive$(url$, wire$) {
            endpoint$ = url$; requestWire$ = wire$; sent$ = wire$[2]
            return new Promise(resolve$ => {releaseWrite$ = resolve$})
        }
        const writeHost$ = {
            exports: {}, STORE_PATH: storage$, FormData, Blob, crypto, console, md_blob: class {},
            isReadonlyPersistentReceiver$: () => false, isRef$: value$ => value$ === savedRef$,
            metadataFieldId$: field$ => field$.code$, sys_mime_type: {values_$: {}},
            q_persistent_save_api_req: {fields_$: {object_type$: {code$: 1}, data$: {code$: 2}, views$: {code$: 3}, creation_key$: {code$: 4}, characteristics$: {code$: 5}, params$: {code$: 6}, document_write_mode$: {code$: 7}}},
            sys_document_write_mode: {post$: {}, save$: {}, undo$: {}},
            configurationRequestContext$: () => ({}), md_catalog: class {}, md_document: class {}, objectIsFolder$: () => false, fieldAppliesToObject$: () => true,
            ui_enum_form_window_open_lock_mode: {lock_owner$: 1}, ui_enum_form_view_mode: {floating$: 1},
            fetchPost: (url$, request$) => receive$(url$, structuredClone(request$)),
            fetchAny: (url$, request$) => receive$(url$, JSON.parse(request$.body.get("request"))),
            strictSaveObjectResponse$: (_type$, response$) => ({decoded$: response$, views$: [], messages$: []}),
            admitRefTargetPatches$: (_ref$, decoded$) => {admissions$++; canonical$ = decoded$.value$[storage$]}, notifyChanged$: async () => {}, invalidateUI() {},
        }
        vm.runInNewContext((await transformWithOxc(`${blobSource$.slice(blobClass$.start, blobClass$.end)}
            ${writeBodies$.map(node$ => writeSource$.slice(node$.start, node$.end)).join("\n")}
            ${editorSource$.slice(editor$.start, editor$.end)}
            exports.editor$ = persistentEditorParameters$;
            exports.write$ = persistentObjectWrite$; exports.Blob$ = BlobValue$`, "fixture.ts")).code, writeHost$)
        const Blob$ = writeHost$.exports.Blob$
        for (const close$ of [false, true]) for (const scenario$ of ["scalar", "clear", "nested", "list", "blob-replace", "blob-clear", "normal"]) {
            const race$ = create$(); let closes$ = 0
            race$.close$ = () => {closes$++; return true}
            const field$ = (name$, code$, value_type$ = {}) => ({name$, code$, value_type$})
            const main$ = {
                ref$: savedRef$,
                metadata_$: {empty_value_$: savedRef$, fields_$: {
                    value$: field$("value$", 1), normalized$: field$("normalized$", 2), nested$: field$("nested$", 3),
                    rows$: field$("rows$", 4), blob$: field$("blob$", 5, writeHost$.md_blob),
                }},
                [storage$]: {value$: "sent", normalized$: "raw", nested$: {value$: "before"}, rows$: [1],
                    blob$: new Blob$(0, undefined, 5, scenario$ === "scalar" ? undefined : new Blob(["sent bytes"])), version$: 1, ref$: savedRef$},
                get blob$() {return this[storage$].blob$},
                toJSON() {
                    const own$ = this[storage$]
                    return {1: own$.value$, 2: own$.normalized$, 3: own$.nested$, 4: own$.rows$, 5: own$.blob$.toJSON(), "-16": own$.version$}
                },
            }
            race$.parameters$.main$ = main$
            const writeState$ = {}
            main$.write_$ = writeHost$.exports.write$.bind(main$, writeState$)
            const accept$ = writeHost$.exports.editor$(main$, race$).before_accept$
            const mode$ = writeHost$.sys_document_write_mode.post$
            race$.parameters$.before_accept$ = (value$,form$,options$) => accept$(value$,form$,{...options$, document_write_mode$: mode$})
            const params$ = scenario$ === "normal" ? undefined : close$ ? null : {source: "save", scenario: scenario$}
            const request$ = close$ ? race$.accept_$(undefined, {params$}) : race$.save_$(undefined, {params$})
            await Promise.resolve()
            assert.equal(endpoint$, scenario$ === "scalar" ? "runtime/save_obj" : "runtime/save_obj_with_blobs")
            assert.equal(Object.hasOwn(requestWire$, "6"), params$ !== undefined)
            assert.deepEqual(requestWire$[6], params$)
            assert.equal(requestWire$[7],"post")
            assert.equal(main$.write_$({document_write_mode$:mode$}),writeState$.pending_write$.request$)
            await assert.rejects(main$.write_$({document_write_mode$:writeHost$.sys_document_write_mode.save$}), /in progress/)
            assert.equal(sent$[1], "sent", "Write captures the earlier value")
            const own$ = main$[storage$]
            switch (scenario$) {
                case "scalar": own$.value$ = "newer unsaved edit"; break
                case "clear": delete own$.value$; break
                case "nested": own$.nested$.value$ = "newer nested edit"; break
                case "list": own$.rows$.push(2); break
                case "blob-replace": own$.blob$ = own$.blob$.replace$(new Blob(["newer bytes"])); break
                case "blob-clear": own$.blob$ = own$.blob$.clear$(); break
            }
            const retainedBlob$ = own$.blob$
            if (scenario$ !== "normal") race$.modified$ = true
            const beforeAdmissions$ = admissions$
            releaseWrite$({value$: {[storage$]: {value$: "sent", normalized$: "server normalized", nested$: {value$: "server nested"},
                rows$: [1], blob$: new Blob$(1, savedRef$.ref_guid_$, 5), version$: 2, ref$: savedRef$}, ref$: savedRef$},
                supplied_fields$: ["value$", "normalized$", "nested$", "rows$", "blob$", "version$", "ref$"]})
            assert.equal(await request$, scenario$ === "normal")
            assert.equal(race$.modified$, scenario$ !== "normal")
            assert.equal(closes$, close$ && scenario$ === "normal" ? 1 : 0, "A newer edit prevents OK from closing")
            assert.equal(admissions$, beforeAdmissions$ + 1)
            assert.equal(canonical$.value$, "sent", "Canonical target receives the committed candidate")
            assert.equal(own$.ref$, savedRef$); assert.equal(own$.version$, 2, "Next write uses the committed optimistic-lock baseline")
            assert.equal(own$.normalized$, "server normalized", "Unchanged fields still receive server normalization")
            assert.equal(own$.value$, scenario$ === "scalar" ? "newer unsaved edit" : scenario$ === "clear" ? undefined : "sent")
            assert.equal(own$.nested$.value$, scenario$ === "nested" ? "newer nested edit" : "server nested")
            assert.equal(JSON.stringify(own$.rows$), scenario$ === "list" ? "[1,2]" : "[1]")
            assert.equal(own$.blob$.version$, 1)
            assert.equal(own$.blob$.pending_data$, scenario$ === "blob-replace" ? retainedBlob$.pending_data$ : scenario$ === "blob-clear" ? null : undefined)
        }
        console.log("PASS D02 actual submit/write/storage: Save and OK retain newer scalar/clear/nested/list/Blob edits, canonical commit, normalized untouched fields, ref/version baseline")
    }
}
await check$()
