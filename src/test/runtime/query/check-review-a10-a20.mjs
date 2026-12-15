import assert from "node:assert/strict"
import fs from "node:fs"
import vm from "node:vm"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"
import {minify} from "terser"

async function check$() {
    const source$ = fs.readFileSync("src/platform/metadata/impl-tree.ts", "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")
    const host$ = {exports: {}, attr_field: class {}, md_root: class {}, STORE_PATH: Symbol(), assign: Object.assign,
        createNullObjectIfUndefined: () => Object.create(null), createObject: Object.create, defineProperty: Object.defineProperty,
        getOwnPropertyDescriptor: Object.getOwnPropertyDescriptor, getPrototypeOf: Object.getPrototypeOf, hasOwn: Object.hasOwn,
        Object_prototype: Object.prototype, setPrototypeOf: Object.setPrototypeOf, isMdTsJsonMode$: () => false}
    vm.runInNewContext(stripTypeScriptTypes(`${source$}\nexports.Tree = Tree`), host$)
    const Tree$ = host$.exports.Tree
    let amount$ = 4
    const fields$ = Object.create({amount$: {}})
    const materializer$ = Object.assign(() => Object.freeze(Object.create({get amount$() {return amount$}, set amount$(value$) {amount$ = Math.trunc(Number(value$))}})), {fields_$: fields$})
    const tree$ = new Tree$(undefined, materializer$), row$ = tree$.addLast()
    assert(Object.isFrozen(row$))
    const before$ = [tree$.ver, tree$.rVer]
    for (const key$ of ["amount$.nested$", "missing$", "__proto__", "children"]) assert.throws(() => row$.set(key$, 7), /Unknown tree row field/)
    assert.equal(amount$, 4); assert.deepEqual([tree$.ver, tree$.rVer], before$)
    row$.set("amount$", 7.9); assert.equal(amount$, 7); assert.deepEqual([tree$.ver, tree$.rVer], [before$[0] + 1, before$[1]])
    const plain$ = new Tree$([{amount$: 1}]), plainRow$ = plain$.firstRow
    plainRow$.set("amount$", 2); assert.equal(plainRow$.amount$, 2)
    assert.throws(() => plainRow$.set("missing$", 3), /Unknown tree row field/)
    let projected$ = ["amount$", "ref$"]
    const view$ = new Tree$([{ref$: "R"}], undefined, () => projected$)
    view$.firstRow.set("amount$", 8); assert.equal(view$.firstRow.amount$, 8)
    projected$ = ["ref$"]; assert.throws(() => view$.firstRow.set("amount$", 9), /Unknown tree row field/)
    const copy$ = view$.copy_owned_collection_$(value$ => value$)
    assert.throws(() => copy$.firstRow.set("amount$", 9), /Unknown tree row field/)
    const canonical$ = plain$.copy_owned_collection_$(value$ => value$, () => true)
    assert.throws(() => canonical$.firstRow.set("amount$", 4), /canonical/)
    const mangled$ = await minify(stripTypeScriptTypes(`${source$}\nconst t = new Tree([{amount$: 1}]); t.firstRow.set(Object.keys({amount$: 1})[0], 2); exports.value = t.firstRow.amount$; exports.rVer = t.rVer;`), {mangle: {properties: {regex: /\$$/}}, compress: false})
    const mangledHost$ = {...host$, exports: {}}; vm.runInNewContext(mangled$.code, mangledHost$)
    assert.equal(mangledHost$.exports.value, 2); assert.equal(mangledHost$.exports.rVer, 2)

    // Explicit display columns omit conditional-appearance and picture inputs.
    // Exercise the actual Dynamic View source factory, then reconcile its rows.
    const viewSource$ = fs.readFileSync('src/platform/query/dynamic-view-ui.tsx','utf8')
    const viewAst$ = parse(viewSource$,{sourceType:'module',plugins:['typescript','jsx']})
    const viewClass$ = viewAst$.program.body.find(node$=>node$.declaration?.id?.name==='sys_ui_f_dynamic_view').declaration
    const initialize$ = viewClass$.body.body.find(node$=>node$.key?.name==='initialize_source_$')
    assert.ok(initialize$)
    const viewHost$ = {exports:{},Tree:Tree$,keyNames$:{ref$:'ref$',default_picture_$:'default_picture_$',group_caption$:'group_caption$'}}
    vm.runInNewContext(stripTypeScriptTypes(`class Subject$ {${viewSource$.slice(initialize$.start,initialize$.end)}}; exports.Subject$=Subject$`),viewHost$)
    const projectedView$ = new viewHost$.exports.Subject$()
    projectedView$.effective_fields_$ = [{name$:'description$'},{name$:'status$'}]
    let requestFields$ = [...projectedView$.effective_fields_$,{name$:'department$'},{name$:'picture$'}]
    projectedView$.effective_fields_for_request_$ = () => requestFields$
    projectedView$.initialize_source_$()
    const projectedRow$ = projectedView$.source_$.addLast({description$:'Service'})
    projectedRow$.set('department$','North'); projectedRow$.set('picture$','image')
    assert.equal(projectedRow$.department$,'North'); assert.equal(projectedRow$.picture$,'image')
    const rowVersion$ = projectedView$.source_$.ver
    assert.throws(()=>projectedRow$.set('unpublished$','bad'),/Unknown tree row field/)
    assert.equal(projectedView$.source_$.ver,rowVersion$)
    requestFields$ = projectedView$.effective_fields_$
    assert.throws(()=>projectedRow$.set('department$','South'),/Unknown tree row field/)

    const formSource$ = fs.readFileSync("src/platform/ui/form/runtime-form.tsx", "utf8")
    const ast$ = parse(formSource$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const form$ = ast$.program.body.find(node$ => node$.declaration?.id?.name === "RuntimeForm" && node$.declaration.type === "ClassDeclaration").declaration
    const names$ = ["render_state_$", "report_render_error_$", "doRender_$"]
    const members$ = form$.body.body.filter(node$ => names$.includes(node$.key?.name))
    const capabilities$ = fs.readFileSync("src/platform/runtime/live-capabilities.ts", "utf8")
    const lookup$ = parse(capabilities$, {sourceType: "module", plugins: ["typescript"]}).program.body
        .find(node$ => node$.declaration?.id?.name === "capabilitiesFor$")?.declaration
    assert(lookup$, "capabilitiesFor$")
    const logs$ = [], notifications$ = []
    const formsHost$ = {exports: {}, console: {log: (...args$) => logs$.push(args$)}, queueMicrotask,
        getFormDataByPath: (_form$, path$) => path$.read$(), getAttributeByPath: () => 0}
    const globals$ = fs.readFileSync("src/platform/runtime/globals.ts", "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")
    vm.runInNewContext(stripTypeScriptTypes(`${globals$}
        ${capabilities$.slice(lookup$.start, lookup$.end)}
        class md_persistent {}
        class Subject$ {
            parameters$ = {}
            ${members$.map(node$ => formSource$.slice(node$.start, node$.end)).join("\n")}
        }
        exports = {Subject$, invalidateUI, gAllOpenForms}`), formsHost$)
    const subjects$ = [0, 1, 2].map(index$ => {
        const subject$ = new formsHost$.exports.Subject$()
        subject$.form_class_$ = `form-${index$}`; subject$.open_id_$ = index$
        subject$.layout_states_$ = {visible$: true}
        subject$.listeners_$ = new Map([[() => notifications$.push(index$), {paths$: new Map([[{read$: () => {if (subject$.broken$) throw subject$.broken$; return 2}}, {value$: 1, valueString$: "1", attribute$: 0}]])}]])
        formsHost$.exports.gAllOpenForms.add(subject$)
        return subject$
    })
    const firstError$ = Error("first path failed"), middleError$ = Error("middle path failed")
    subjects$[0].broken$ = firstError$; let fallbacks$ = 0
    subjects$[0].render_state_$.listeners$.add(() => {fallbacks$++})
    formsHost$.exports.invalidateUI(); await Promise.resolve()
    assert.deepEqual(notifications$, [1, 2]); assert.equal(logs$[0].at(-1), firstError$); assert.equal(fallbacks$, 1)
    subjects$[1].broken$ = middleError$; notifications$.length = 0
    formsHost$.exports.invalidateUI(); await Promise.resolve()
    assert.deepEqual(notifications$, [2]); assert.equal(logs$[1].at(-1), middleError$)
    formsHost$.exports.invalidateUI(); await Promise.resolve(); assert.equal(logs$.length, 2); assert.equal(fallbacks$, 1)

    const publication$ = fs.readFileSync("src/platform/configurator/save-to-pg.ts", "utf8")
    const publicationAst$ = parse(publication$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const format$ = publicationAst$.program.body.find(node$ => node$.type === "FunctionDeclaration" && node$.id.name === "postgresTemporalPresentationFormat$")
    const values$ = Object.fromEntries(["date$", "date_time$", "time$", "timestamp$", "month$", "quarter$", "year$"].map(name$ => [name$, {}]))
    for (const value$ of Object.values(values$)) value$.metadata_$ = {values_$: values$}
    const wireHost$ = {exports: {}, temporalFormat$: type$ => ({kind$: type$.mode$, iso$: false, formatter$: new Intl.DateTimeFormat("en-US", {timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit"})})}
    vm.runInNewContext(stripTypeScriptTypes(`${publication$.slice(format$.start, format$.end)}\nexports.format$ = postgresTemporalPresentationFormat$`), wireHost$)
    for (const [key$, expected$] of [["date$", "date"], ["date_time$", "datetime"], ["time$", "time"], ["timestamp$", "timestamp"], ["month$", "month"], ["quarter$", "quarter"], ["year$", "year"], [undefined, "datetime"]]) assert.equal(wireHost$.exports.format$({mode$: values$[key$]}).temporal_kind, expected$)
    assert.throws(() => wireHost$.exports.format$({mode$: {metadata_$: {values_$: values$}}}), /Unknown temporal kind/)
    console.log("PASS A10/A13/A20: descriptor/projected/plain rows, reject-without-mutation, versions, canonical guard, property mangling; per-form scan isolation; all temporal wire kinds")
}
await check$()
