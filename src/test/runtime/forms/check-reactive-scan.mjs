import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"
import {performance} from "node:perf_hooks"

function module$(file$, host$, exports$) {
    const source$ = fs.readFileSync(file$, "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")
    vm.runInNewContext(stripTypeScriptTypes(`${source$}\nexports.checked = {${exports$}}`), host$)
    return host$.exports.checked
}
function member$(file$, class$, name$) {
    const source$ = fs.readFileSync(file$, "utf8")
    const ast$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const declaration$ = ast$.program.body.map(node$ => node$.declaration ?? node$).find(node$ => node$.type === "ClassDeclaration" && node$.id?.name === class$)
    const method$ = declaration$.body.body.find(node$ => node$.key?.name === name$)
    assert(method$, `${class$}.${name$}`)
    return source$.slice(method$.start, method$.end)
}
function functions$(file$, names$) {
    const source$ = fs.readFileSync(file$, "utf8")
    const ast$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    return names$.map(name$ => {
        const node$ = ast$.program.body.map(node$ => node$.declaration ?? node$).find(node$ => node$.type === "FunctionDeclaration" && node$.id?.name === name$)
        assert(node$, name$)
        return source$.slice(node$.start, node$.end)
    }).join("\n")
}
async function check$() {
    const store$ = Symbol("store")
    const hierarchyHost$ = {exports: {}, md_catalog: class {}, md_characteristic_type_plan: class {}, attr_standard: class {}, keyNames$: {is_group$: "is_group$"}}
    const hierarchy$ = functions$("src/platform/metadata/hierarchy.ts", ["folderCatalog$", "objectIsFolder$", "fieldAppliesToObject$"])
    vm.runInNewContext(stripTypeScriptTypes(hierarchy$ + "\nexports.checked = {objectIsFolder$, fieldAppliesToObject$}"), hierarchyHost$)
    const sys_uuid = {empty_value_$: "00000000-0000-0000-0000-000000000000", format_value_$: String}
    class md_document {}
    const representations$ = module$("src/platform/metadata/metadata-representations.ts", {exports: {}, md_document, ...hierarchyHost$.exports.checked, sys_uuid, STORE_PATH: store$, STR_conf_mode_$: "conf_mode_$", __IS_DEV__: true}, "persistentRepresentation$, presentationTemplateRepresentation$, preparePresentationPlan$, implicitPresentationPartSettings$, orderDocumentPresentation$")

    // Imported UNF documents declare date before code. A default reference
    // is also used by recorders in the currency difference report.
    class Payment extends md_document {}
    class attr_standard {}
    class md_string {static format_value_$(value$) {return String(value$)}}
    Payment.description$ = "Payment"
    Payment[store$] = {presentation_runtime_$: {}}
    const standard$ = name$ => Object.assign(new attr_standard(), {name$, value_type$: md_string})
    Payment.fields_$ = {date$: standard$("date$"), code$: standard$("code$")}
    const policy$ = module$("src/platform/runtime/reference-presentation-policy.ts", {
        exports: {}, ...representations$, md_document, md_settings: class {}, md_enum: class {}, md_catalog: class {},
        md_exchange_plan: class {}, md_string, attr_standard, attr_scalar: class {}, valuesIncludingInherited: Object.values,
    }, "effectivePresentationTemplate$")
    const payment$ = {metadata_$: Payment, date$: "2026-01-31", code$: "AB-42"}
    representations$.preparePresentationPlan$(Payment)
    assert.equal(representations$.persistentRepresentation$(payment$), "Payment AB-42 dated 2026-01-31")
    const sequence$ = () => Array.from(policy$.effectivePresentationTemplate$(Payment), p$ => p$.field$.name$)
    assert.deepEqual(sequence$(), ["code$", "date$"], "Database default has the same order as the in-memory plan")
    Payment.presentation_template$ = {date$: {suffix$: " / "}, code$: {}}
    representations$.preparePresentationPlan$(Payment)
    assert.equal(representations$.persistentRepresentation$(payment$), "2026-01-31 / AB-42")
    assert.deepEqual(sequence$(), ["date$", "code$"], "Explicit order takes precedence")
    let enumerations$ = 0, formatted$ = 0
    const field$ = name$ => ({name$: name$, value_type$: {format_value_$(value$) {formatted$++; return value$ == null ? "" : String(value$)}}})
    const fields$ = {description$: field$("description$"), second$: field$("second$")}
    for (let index$ = 0; index$ < 80; index$++) fields$[`unused${index$}$`] = field$(`unused${index$}$`)
    const metadata$ = {name$: "review_plan", fields_$: new Proxy(fields$, {ownKeys(target$) {enumerations$++; return Reflect.ownKeys(target$)}}), [store$]: {presentation_runtime_$: {}}}
    representations$.preparePresentationPlan$(metadata$)
    const value$ = {metadata_$: metadata$, description$: "First", second$: "Second"}
    const zero$ = {...value$, description$: sys_uuid.empty_value_$}
    assert.equal(representations$.presentationTemplateRepresentation$(zero$, {description$: {}}), sys_uuid.empty_value_$)
    const uuidMetadata$ = {...metadata$, fields_$: {description$: {...fields$.description$, value_type$: sys_uuid}}}
    assert.equal(representations$.presentationTemplateRepresentation$({...zero$, metadata_$: uuidMetadata$}, {description$: {}}), "")
    const preparedEnumerations$ = enumerations$
    for (let repeat$ = 0; repeat$ < 1000; repeat$++) assert.equal(representations$.persistentRepresentation$(value$), "First")
    assert.equal(enumerations$, preparedEnumerations$, "Committed representation must not enumerate metadata again")
    value$.description$ = "Unsaved"
    assert.equal(representations$.persistentRepresentation$(value$), "Unsaved", "Plan never caches mutable object text")
    const template$ = {second$: {prefix$: "[", suffix$: "]"}, description$: {prefix$: "/", optional$: 1}}
    const projected$ = {...metadata$, name$: "other_profile", fields_$: {second$: fields$.second$, description$: fields$.description$}, presentation_template$: template$, [store$]: {presentation_runtime_$: {}}}
    representations$.preparePresentationPlan$(projected$)
    assert.equal(representations$.persistentRepresentation$({...value$, metadata_$: projected$}), "[Second]/Unsaved")
    assert.equal(representations$.presentationTemplateRepresentation$({...value$, metadata_$: projected$}, {}), "", "Ad hoc template does not reuse the class plan")
    assert.equal(representations$.persistentRepresentation$({...value$, second$: "", metadata_$: projected$}), "", "Required empty part erases representation")
    assert.equal(representations$.persistentRepresentation$({...value$, description$: "", metadata_$: projected$}), "[Second]", "Optional empty part keeps representation")
    projected$[store$].conf_mode_$ = true
    template$.second$.prefix$ = "("
    assert.equal(representations$.persistentRepresentation$({...value$, metadata_$: projected$}), "(Second]/Unsaved", "Configurator nested settings are read live")
    assert.throws(() => representations$.presentationTemplateRepresentation$(value$, {missing$: {}}), /unavailable/)
    assert.throws(() => representations$.presentationTemplateRepresentation$(value$, {description$: []}), /invalid presentation/)
    const bad$ = {...metadata$, fields_$: {description$: {name$: "description$"}}, [store$]: {presentation_runtime_$: {}}}
    assert.throws(() => representations$.preparePresentationPlan$(bad$), /no scalar formatter/)
    console.log(`PASS A01 representation: plan isolation, ${preparedEnumerations$} initial metadata scan(s), zero repeated scans, live unsaved values, draft mutation, fail-fast`)

    // Both probes run the real scan on standalone forms without a persistent main object.
    const scanForm$ = stripTypeScriptTypes(`
        ${functions$("src/platform/runtime/live-capabilities.ts", ["capabilitiesFor$"])}
        class md_persistent {}
        class Form$ {
            parameters$ = {}
            render_state_$ = {failed$: false}
            layout_states_$ = {visible$: true}
            listeners_$ = new Map()
            ${member$("src/platform/ui/form/runtime-form.tsx", "RuntimeForm", "doRender_$")}
        }
        exports.Form$ = Form$
    `)
    const calls$ = {read$: 0, descriptor$: 0, text$: 0, notify$: 0}
    const formHost$ = {exports: {}, getFormDataByPath(form$, path$, row$) {calls$.read$++; return path$.read$(form$, row$)}, getAttributeByPath(form$, path$) {calls$.descriptor$++; return path$.attribute$}}
    vm.runInNewContext(scanForm$, formHost$)
    const form$ = new formHost$.exports.Form$()
    const listen$ = (path$, value$, text$ = "" + value$, attribute$ = 0, row$) => {
        const listener$ = () => {calls$.notify$++}
        form$.listeners_$.set(listener$, {paths$: new Map([[path$, {value$: value$, valueString$: text$, attribute$}]]), row$})
        return listener$
    }
    const version$ = {version$: 0}
    listen$(version$, 0)
    form$.doRender_$()
    assert.equal(calls$.read$, 0, "Zero version is a version path, not a data path")
    version$.version$++; form$.doRender_$(); assert.equal(calls$.notify$, 1)
    form$.listeners_$.clear()
    const mutable$ = {value$: "A", toString() {calls$.text$++; return this.value$}}
    const otherForm$ = {current$: mutable$}
    const mutablePath$ = {read$: () => otherForm$.current$}
    listen$(mutablePath$, mutable$)
    mutable$.value$ = "B"; form$.doRender_$(); assert.equal(calls$.notify$, 2, "Same identity unsaved change from another form stays visible")
    otherForm$.current$ = {value$: "C", toString() {return this.value$}}
    const beforeText$ = calls$.text$; form$.doRender_$()
    assert.equal(calls$.text$, beforeText$, "Changed identity does not need stale string comparison")
    assert.equal(calls$.notify$, 3, "Intermediate reference/current row replacement notifies")
    form$.listeners_$.clear()
    const descriptorPath$ = {read$: () => 7, attribute$: {}}
    listen$(descriptorPath$, 7, "7", {})
    form$.doRender_$(); assert.equal(calls$.notify$, 4, "Unchanged primitive still checks descriptor changes")
    const beforeRead$ = calls$.read$
    form$.layout_states_$.visible$ = false; form$.doRender_$(); assert.equal(calls$.read$, beforeRead$)
    form$.layout_states_$.visible$ = true; form$.doRender_$(); assert.equal(calls$.notify$, 5)
    console.log("PASS A01 actual scan: version zero, cross-form mutable values, intermediate replacement, descriptor changes, hidden/fixture_a catch-up")

    class Field$ {}
    class Event$ extends Field$ {}
    let invalidations$ = 0, revisions$ = 0
    const attrHost$ = {exports: {}, sys_uuid, STORE_PATH: store$, STR_impl_$: "impl_$", StandardAttributeMap: {},
        attr_field: Field$, attr_event: Event$, attr_scalar_ref_union: class extends Field$ {}, attr_dynamic_view: class extends Field$ {}, attr_standard: class extends Field$ {},
        md_blob: class {}, md_root: class {}, md_persistent: class {}, md_enum: class {}, sys_enum: class {},
        fieldTarget$: value$ => value$, classToken$: value$ => typeof value$ === "function", isReadonlyPersistentReceiver$: () => false, canonicalValueGuard$: () => undefined,
        metadataResolutionRoot$: () => undefined, isTypedMetadataPathField$: () => false, Ref: class {},
        invalidateUI: () => {invalidations$++}, Blob: class {}}
    const scalarFunctions$ = functions$("src/platform/metadata/impl-metadata.ts", ["mdNewBoolean", "mdNewNumber", "mdNewString"])
    vm.runInNewContext(stripTypeScriptTypes(`${scalarFunctions$}\nexports.scalars = {mdNewBoolean, mdNewNumber, mdNewString}`), attrHost$)
    const scalars$ = attrHost$.exports.scalars
    Object.assign(attrHost$, {md_boolean: {adjust_value$: scalars$.mdNewBoolean}, md_number: {adjust_value$: scalars$.mdNewNumber}, md_string: {adjust_value$: scalars$.mdNewString}})
    const getter$ = functions$("src/platform/metadata/impl-attr.ts", ["attrFieldGetDescriptor"])
    vm.runInNewContext(stripTypeScriptTypes(`${getter$}\nexports.descriptor = attrFieldGetDescriptor`), attrHost$)
    for (const [normalize$, empty$, input$, equalInput$] of [[scalars$.mdNewString, "", "hello", "hello"], [scalars$.mdNewNumber, 0, 12, "12"], [scalars$.mdNewBoolean, false, true, 1]]) {
        const type$ = {adjust_value$: normalize$, empty_value_$: empty$, [store$]: {}}
        const field$ = Object.assign(new Field$(), {[store$]: {name$: "value$", value_type$: type$}, metadata_$: {}})
        const setter$ = attrHost$.exports.descriptor.call(field$).set
        const owner$ = {[store$]: {owner_item_version_updates_$: new Set([() => {revisions$++}])}}
        setter$.call(owner$, input$)
        const before$ = invalidations$, beforeRevision$ = revisions$
        setter$.call(owner$, equalInput$)
        assert.equal(invalidations$, before$); assert.equal(revisions$, beforeRevision$)
        setter$.call(owner$, null)
        assert.equal(invalidations$, before$ + 1)
        setter$.call(owner$, undefined)
        assert.equal(invalidations$, before$ + 1, "Repeated empty is a no-op")
        setter$.call(owner$, {toString: () => "", valueOf: () => 0})
        assert.equal(invalidations$, before$ + 2, "Object coercion retains conservative invalidation")
    }
    const custom$ = {adjust_value$: value$ => value$, empty_value_$: ""}
    const customField$ = Object.assign(new Field$(), {[store$]: {name$: "value$", value_type$: custom$}, metadata_$: {}})
    const customOwner$ = {[store$]: {value$: "same"}}
    const beforeCustom$ = invalidations$
    attrHost$.exports.descriptor.call(customField$).set.call(customOwner$, "same")
    assert.equal(invalidations$, beforeCustom$ + 1, "Custom normalizer side effects keep original invalidation")
    const frozenField$ = Object.assign(new Field$(), {[store$]: {name$: "value$", value_type$: custom$, frozen$: true}, metadata_$: {}})
    const beforeRejected$ = invalidations$
    assert.throws(() => attrHost$.exports.descriptor.call(frozenField$).set.call(customOwner$, "changed"), /not available for modification/)
    assert.equal(invalidations$, beforeRejected$, "Rejected frozen writes do not notify")
    const canonicalOwner$ = {[store$]: {value$: "same"}}
    attrHost$.isReadonlyPersistentReceiver$ = value$ => value$ === canonicalOwner$
    assert.throws(() => attrHost$.exports.descriptor.call(customField$).set.call(canonicalOwner$, "changed"), /cannot modify a canonical/)
    assert.equal(invalidations$, beforeRejected$, "Canonical write protection remains before invalidation")
    const staticOwner$ = function StaticOwner$() {}
    staticOwner$[store$] = {value$: "same", impl_$: {after_set_static_value_$() {throw new Error("Rollback check")}}}
    assert.throws(() => attrHost$.exports.descriptor.call(customField$).set.call(staticOwner$, "changed"), /Rollback check/)
    assert.equal(staticOwner$[store$].value$, "same", "Static hook failure restores prior storage")
    assert.equal(invalidations$, beforeRejected$ + 1, "Static hooks retain conservative invalidation")
    console.log("PASS A01 actual accessors: equal normalized Number/String/Boolean and empty no-ops, changed revisions, custom/object-coercion path, frozen/canonical rejection, static rollback")

    const proxy$ = Symbol("path"), appearanceHost$ = {exports: {}, PROXY_PATH: proxy$}
    vm.runInNewContext(stripTypeScriptTypes(`class View$ {${member$("src/platform/query/dynamic-view-ui.tsx", "sys_ui_f_dynamic_view", "window_row_appearance_$")}}; exports.View$ = View$`), appearanceHost$)
    const view$ = new appearanceHost$.exports.View$()
    const display$ = [{name$: "one$", path$: [1], value_type$: {horizontal_align_value_$: () => "right"}}, {name$: "two$", path$: [2], value_type$: {horizontal_align_value_$: () => "left"}}]
    const firstColumn$ = {}, secondColumn$ = {}, explicit$ = {data_path$: {[proxy$]: ["row$", "one$"]}}
    const predicates$ = []
    view$.appearance_plan_$ = {rules$: [
        {targets$: undefined, css$: "color:red", matches$: read$ => {predicates$.push("all"); return read$("hidden$") === true}},
        {targets$: new Set(["1"]), css$: "font-weight:bold", matches$: () => {predicates$.push("one"); return true}},
        {targets$: new Set(), css$: "display:none", matches$: () => true},
    ]}
    view$.auto_columns_$ = [firstColumn$, secondColumn$]
    view$.effective_fields_for_request_$ = () => display$
    view$.display_fields_$ = () => display$
    const decorated$ = view$.window_row_appearance_$(name$ => name$ === "hidden$")
    assert.equal(decorated$(firstColumn$).css$, "color:red;font-weight:bold")
    assert.equal(decorated$(secondColumn$).css$, "color:red")
    assert.equal(decorated$(firstColumn$).default_alignment$, "right")
    assert.equal(predicates$.length, 2, "Predicates execute once per row, not per cell")
    const holder$ = view$.appearance_columns_$
    assert.equal(decorated$(explicit$).css$, "color:red;font-weight:bold")
    explicit$.data_path$[proxy$] = ["row$", "two$"]
    assert.equal(decorated$(explicit$).css$, "color:red", "Explicit path replacement rebinds its column")
    const withoutHidden$ = view$.window_row_appearance_$(() => false)
    assert.equal(withoutHidden$(firstColumn$).css$, "font-weight:bold", "Hidden dependency changes are reevaluated")
    assert.equal(view$.appearance_columns_$, holder$, "Stable settings reuse only the column plan")
    view$.appearance_plan_$ = {rules$: [{targets$: undefined, css$: "color:blue", matches$: () => true}]}
    assert.equal(view$.window_row_appearance_$(() => false)(firstColumn$).css$, "color:blue")
    assert.notEqual(view$.appearance_columns_$, holder$, "Refresh/recompiled appearance replaces the mapping")
    console.log("PASS A01 actual appearance: targets/order, automatic alignment, one predicate per row, explicit rebind, hidden dependency, refresh mapping")

    // Independent integration probe: real path traversal, global queue, scan and scalar setter.
    // React commit is modelled only by taking a fresh subscription snapshot in the callback.
    let queued$ = 0
    const graphHost$ = {exports: {}, queueMicrotask(callback$) {queued$++; queueMicrotask(callback$)}}
    const globals$ = module$("src/platform/runtime/globals.ts", graphHost$, "gAllOpenForms, invalidateUI")
    const pathApi$ = module$("src/platform/ui/form/form-data-path.ts", graphHost$, "getFormDataByPath, getAttributeByPath, formPathOwner$")
    vm.runInNewContext(scanForm$, graphHost$)
    const rowForm$ = new graphHost$.exports.Form$()
    const part$ = () => ({quantity$: 7, metadata_$: {fields_$: {quantity$: {}}}})
    const row$ = {part$: part$()}
    const rowPath$ = Object.freeze(["row$", "part$", "quantity$"])
    assert.equal(pathApi$.getFormDataByPath(rowForm$, [], row$), rowForm$)
    assert.equal(pathApi$.getFormDataByPath(rowForm$, ["row$"], row$), row$)
    assert.equal(pathApi$.formPathOwner$(rowForm$, ["row$", "part$"], row$), row$)
    assert.equal(pathApi$.getFormDataByPath(rowForm$, rowPath$, row$), 7)
    const attribute$ = row$.part$.metadata_$.fields_$.quantity$
    assert.equal(pathApi$.getAttributeByPath(rowForm$, rowPath$, row$), attribute$)
    let changes$ = 0
    rowForm$.listeners_$.set(() => changes$++, {row$, paths$: new Map([[rowPath$, {value$: 7, valueString$: "7", attribute$}]])})
    rowForm$.doRender_$()
    assert.equal(changes$, 0)
    row$.part$ = part$()
    rowForm$.doRender_$()
    assert.equal(changes$, 1, "A different row descriptor notifies even with the same value")
    assert.equal(pathApi$.formPathOwner$(rowForm$, rowPath$, row$), row$.part$)
    row$.part$ = undefined
    assert.equal(pathApi$.getFormDataByPath(rowForm$, rowPath$, row$), undefined)
    assert.equal(pathApi$.getAttributeByPath(rowForm$, rowPath$, row$), undefined)
    console.log("PASS A01 row paths: direct and nested owners, descriptor replacement, missing intermediate")

    const makeForm$ = () => {
        const result$ = new graphHost$.exports.Form$()
        globals$.gAllOpenForms.add(result$)
        return result$
    }
    const producer$ = makeForm$(), consumer$ = makeForm$(), unrelated$ = makeForm$()
    const snapshot$ = (form$, path$) => {
        const value$ = path$.version$ !== undefined ? path$.version$ : pathApi$.getFormDataByPath(form$, path$)
        return {value$, valueString$: "" + value$, attribute$: 0}
    }
    const watch$ = (form$, path$) => {
        const calls$ = {count$: 0}, paths$ = new Map([[path$, snapshot$(form$, path$)]])
        form$.listeners_$.set(() => {calls$.count$++; paths$.set(path$, snapshot$(form$, path$))}, {paths$})
        return calls$
    }
    attrHost$.invalidateUI = globals$.invalidateUI
    const actualType$ = {adjust_value$: scalars$.mdNewString, empty_value_$: "", [store$]: {}}
    const actualField$ = Object.assign(new Field$(), {[store$]: {name$: "value$", value_type$: actualType$}, metadata_$: {}})
    const actualDescriptor$ = attrHost$.exports.descriptor.call(actualField$)
    const actualMetadata$ = {name$: "cross_form", fields_$: {value$: field$("value$")}, presentation_template$: {value$: {}}, [store$]: {presentation_runtime_$: {}}}
    representations$.preparePresentationPlan$(actualMetadata$)
    const itemVersion$ = {version$: 1}
    const object$ = {
        [store$]: {value$: "Before", owner_item_version_updates_$: new Set([() => {itemVersion$.version$++}])},
        metadata_$: actualMetadata$, toString() {return representations$.persistentRepresentation$(this)},
    }
    Object.defineProperty(object$, "value$", actualDescriptor$)
    producer$.main$ = object$
    consumer$.other$ = producer$
    unrelated$.constant$ = "unchanged"
    const textWatch$ = watch$(consumer$, ["other$", "main$", "value$"])
    const objectWatch$ = watch$(consumer$, ["other$", "main$"])
    const versionWatch$ = watch$(consumer$, itemVersion$)
    const unrelatedWatch$ = watch$(unrelated$, ["constant$"])
    object$.value$ = "After"
    await Promise.resolve()
    assert.equal(textWatch$.count$, 1); assert.equal(objectWatch$.count$, 1); assert.equal(versionWatch$.count$, 1)
    assert.equal(unrelatedWatch$.count$, 0, "Another form updates without rerendering unrelated subscribers")
    const beforeNoop$ = queued$
    object$.value$ = "After"
    await Promise.resolve()
    assert.equal(queued$, beforeNoop$, "Proven equal scalar assignment does not enqueue a pass")
    producer$.layout_states_$.visible$ = false
    object$.value$ = "Hidden producer update"
    await Promise.resolve()
    assert.equal(textWatch$.count$, 2); assert.equal(objectWatch$.count$, 2)
    consumer$.layout_states_$.visible$ = false
    object$.value$ = "Hidden consumer update"
    await Promise.resolve()
    assert.equal(textWatch$.count$, 2)
    consumer$.layout_states_$.visible$ = true
    globals$.invalidateUI(); await Promise.resolve()
    assert.equal(textWatch$.count$, 3); assert.equal(objectWatch$.count$, 3)
    const replacement$ = {[store$]: {value$: "Replacement"}, metadata_$: actualMetadata$, toString: object$.toString}
    Object.defineProperty(replacement$, "value$", actualDescriptor$)
    producer$.main$ = replacement$
    globals$.invalidateUI(); await Promise.resolve()
    assert.equal(textWatch$.count$, 4); assert.equal(objectWatch$.count$, 4)
    object$.value$ = "Detached"
    await Promise.resolve()
    assert.equal(textWatch$.count$, 4); assert.equal(objectWatch$.count$, 4, "Rebound paths no longer observe the previous object")
    const beforeBatch$ = queued$
    replacement$.value$ = "Batch one"; replacement$.value$ = "Batch two"
    await Promise.resolve()
    assert.equal(queued$, beforeBatch$ + 1); assert.equal(textWatch$.count$, 5); assert.equal(objectWatch$.count$, 5)
    actualMetadata$.fields_$.value$.value_type$.format_value_$ = value$ => `formatted:${value$}`
    globals$.invalidateUI(); await Promise.resolve()
    assert.equal(objectWatch$.count$, 6, "Prepared representation still resolves the current formatter")
    assert.equal(textWatch$.count$, 5)
    assert.equal(unrelatedWatch$.count$, 0)
    console.log("PASS A01 integrated actual-source queue/setter/path/scan: cross-form primitive and representation, owner version, equal no-op, hidden producer, hidden consumer catch-up, rebinding, detached object, coalescing, live formatter")

    if (fs.existsSync("target/a01-baseline/d-metadata-representations.ts")) {
        const old$ = module$("target/a01-baseline/d-metadata-representations.ts", {exports: {}}, "persistentRepresentation$")
        const benchmarkMetadata$ = {...metadata$, fields_$: fields$, [store$]: {presentation_runtime_$: {}}}
        representations$.preparePresentationPlan$(benchmarkMetadata$)
        const sample$ = {metadata_$: benchmarkMetadata$, description$: "Benchmark"}
        const run$ = renderer$ => {
            const start$ = performance.now()
            for (let count$ = 0; count$ < 50000; count$++) assert.equal(renderer$(sample$), "Benchmark")
            return performance.now() - start$
        }
        run$(old$.persistentRepresentation$); run$(representations$.persistentRepresentation$)
        const results$ = {baseline_ms$: [], optimized_ms$: []}
        for (let repeat$ = 0; repeat$ < 5; repeat$++) {
            results$.baseline_ms$.push(run$(old$.persistentRepresentation$))
            results$.optimized_ms$.push(run$(representations$.persistentRepresentation$))
        }
        console.log(`BENCHMARK unthrottled Node, 50000 representations, 82 fields, 5 samples: ${JSON.stringify(results$)}`)
    }
}
await check$()
