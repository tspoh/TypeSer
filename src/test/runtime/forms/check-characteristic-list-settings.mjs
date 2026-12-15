import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"

function checkCharacteristicListSettings$() {
    const source$ = readFileSync("src/platform/query/dynamic-view-ui.tsx", "utf8")
    const declarations$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
        .map(node$ => node$.declaration ?? node$)
    const viewClass$ = declarations$.find(node$ => node$.id?.name === "sys_ui_f_dynamic_view")
    const filterFields$ = declarations$.find(node$ => node$.id?.name === "dynamicViewFilterFields$")
    assert.ok(viewClass$ && filterFields$)

    const methods$ = ["settings_resolution_root_$", "browser_filter_copy_$", "browser_order_copy_$",
        "repair_browser_filter_$", "repair_browser_order_$", "apply_browser_query_settings_$"]
    const bodies$ = methods$.map(name$ => {
        const method$ = viewClass$.body.body.find(node$ => node$.key?.name === name$)
        assert.ok(method$, name$)
        return source$.slice(method$.start, method$.end).replace(/^private /, "")
    })
    const implementation$ = stripTypeScriptTypes(`${source$.slice(filterFields$.start, filterFields$.end)}
class View { ${bodies$.join("\n")} }`)

    const configuration$ = {}
    const system$ = {}
    const store$ = Symbol("materialized metadata")
    const mass$ = "00000000-0000-0000-0000-00000001091a"
    const persistentPath$ = [-1]
    const field$ = () => ({path$: [-1], characteristic_definition$: mass$})
    const rowCollection$ = row$ => ({*iterate() { yield row$ }})
    const serialized$ = {wire: mass$}
    const record$ = {user_setting_id$: "stable", toJSON: () => serialized$}
    const literal$ = {
        [store$]: {value$: 10},
        get field$() { throw new Error("A literal has no stored field branch") },
    }
    const filter$ = {
        ...record$,
        items$: rowCollection$({[store$]: {filter_item$: {left_value$: field$(), [store$]: {right_value$: literal$}}}}),
    }
    const order$ = {...record$, items$: rowCollection$({[store$]: {order_item$: {field$: field$()}}})}
    const tracked$ = []
    const clone$ = value$ => ({
        adjust_value$(input$, root$) {
            assert.equal(input$, serialized$)
            assert.equal(root$, configuration$, "Decode the UUID using the View instance's configuration")
            tracked$.push(value$)
            return value$
        },
    })
    const settings$ = {filter$, order$}
    const main$ = {metadata_$: {parent_$: system$}, [store$]: {type_resolution_root$: configuration$},
        settings$: {firstRow: settings$}}
    const fields$ = new Map([[mass$, {persistent_identity$: true, persistent_path$: persistentPath$, request_path$: persistentPath$}]])
    const dependencies$ = {
        STORE_PATH: store$,
        metadataResolutionRoot$: (value$, type$) => value$[store$]?.type_resolution_root$ ?? type$.parent_$,
        projectDynamicViewSettings$: () => ({projected_field_by_path$: fields$, projected_field_by_persistent_path$: fields$}),
        qFieldKey$: value$ => value$.characteristic_definition$,
        dynamicViewFieldOrderable$: () => true,
        assertDynamicViewSettings$: () => {},
        listSettingLocked$: mode$ => { assert.equal(mode$, undefined); return false },
        restoreProtectedListFilters$: (incoming$, current$) => {assert.equal(incoming$, filter$); assert.equal(current$, filter$)},
        sys_ui_list_options: {defaultFilterId$: "editor-id", defaultAppearanceId$: "appearance-id"},
        q_filter: clone$(filter$),
        q_order: clone$(order$),
    }
    const Class$ = new Function(...Object.keys(dependencies$), implementation$ + "\nreturn View;")(...Object.values(dependencies$))
    const view$ = new Class$()
    view$.data_path$ = main$

    assert.equal(view$.browser_order_copy_$(order$), order$)
    assert.equal(view$.browser_filter_copy_$(filter$), filter$)
    assert.equal(view$.apply_browser_query_settings_$({
        filter$: {user_setting_id$: record$.user_setting_id$, payload$: serialized$},
        order$: {user_setting_id$: record$.user_setting_id$, payload$: serialized$},
    }), true)
    assert.deepEqual(tracked$, [order$, filter$, filter$, order$])
    assert.deepEqual(literal$[store$], {value$: 10})
    console.log("PASS: characteristic sort and literal filter preserve their typed configuration when copied and restored")

    const commands$ = declarations$.find(node$ => node$.id?.name === "dynamicViewAutomaticCommands$")
    assert.ok(commands$)
    const persistent$ = declarations$.find(node$ => node$.id?.name === "persistentObjectCommands$")
    const commandsSource$ = stripTypeScriptTypes(source$.slice(persistent$.start, persistent$.end) + "\n" + source$.slice(commands$.start, commands$.end))
    class ViewMetadata$ {}
    class PlanMetadata$ {}
    class ProductProperty$ extends PlanMetadata$ {}
    ProductProperty$.fields_$ = {}
    const inputs$ = {
        TypeCapability: {view: 1, create: 2, edit: 4, mark: 8, delete: 16}, typeAllows$: form$ => form$.canEdit$,
        capabilitiesFor$: () => undefined, allowsAction$: form$ => form$.canEdit$,
        permittedCommands$: (_form$, commands$) => commands$,
        md_dynamic_view: ViewMetadata$,
        md_characteristic_type_plan: PlanMetadata$,
        md_independent_info_register: class Register$ {},
        sys_event_log_entry: class Journal$ {},
        sys_ui_form_command: {adjust_value$: input$ => input$},
        sys_ui_picture: {adjust_value$: input$ => input$},
        refreshIcon: {},
        isRef$: value$ => !!value$,
        md_enum: class {}, md_document: class {}, attr_standard: class {},
        standardObjectType$: type$ => type$.prototype instanceof PlanMetadata$,
        standardObjectCommand$: (title$, action$) => ({title$, action$}),
        addIcon: {}, editIcon: {}, viewIcon: {}, keyNames$: new Proxy({}, {get: (_o$, k$) => k$}),
        ui_enum_current_row_use: {use$: 1}, createGroupSupported$: () => false, postingField$: () => undefined,
    }
    const commandFactory$ = new Function(...Object.keys(inputs$), commandsSource$ + "\nreturn dynamicViewAutomaticCommands$;")(
        ...Object.values(inputs$),
    )
    const item$ = {form$: {Form$: {}, parameters$: {}, canEdit$: true}, data_path$: Object.assign(new ViewMetadata$(), {main_table$: ProductProperty$}), current_data$: {ref$: {}}}
    assert.equal(commandFactory$(item$).add_characteristic_definition$.title$, "Create")
    assert.equal(commandFactory$(item$).edit_characteristic_definition$.title$, "Edit")
    assert.equal(commandFactory$({...item$, current_data$: undefined}).edit_characteristic_definition$, undefined)
    assert.equal(commandFactory$(item$).find_references$.title$, "Find references")
    assert.deepEqual(Object.keys(commandFactory$({...item$, automatic_object_commands$: false})), ["refresh$"])
    const inspection$ = commandFactory$({...item$, object_forms_read_only_$: true})
    assert.equal(inspection$.view_object$.title$, "View")
    assert.equal(inspection$.add_characteristic_definition$, undefined)
    assert.equal(inspection$.edit_characteristic_definition$, undefined)
    item$.form$.canEdit$ = false
    assert.equal(commandFactory$(item$).view_object$.title$, "View")
    console.log("PASS: characteristic plan lists reuse the persistent Create/Edit commands and respect command disabling")
}

checkCharacteristicListSettings$()

function checkCharacteristicTypeInput$() {
    const input$ = readFileSync("src/platform/ui/field/field-input/FieldInputJSX.tsx", "utf8")
    const expression$ = /const committedText\$ = ([\s\S]+?)\r?\n\s+const displayedText\$/.exec(input$)?.[1]
    assert.ok(expression$, "Check the actual committed-text expression")
    const render$ = new Function("committedChoice$", "listChoiceMode$", "characteristicTypes$", "committedChoiceValue$", "mask$", "item$", "referenceText$", "password$", "dataPathValue$",
        `return (${expression$});`)
    const allowedTypes$ = [class Quantity$ {}, class Choice$ {}]
    assert.equal(render$(undefined, true, allowedTypes$, null, false, undefined, undefined, false, null), "")
    assert.equal(render$(undefined, true, allowedTypes$, undefined, false, undefined, undefined, false, undefined), "")
    assert.equal(render$(undefined, true, allowedTypes$, class Disallowed$ {}, false, undefined, undefined, false, null), "<wrong value>")
    assert.equal(render$(undefined, true, allowedTypes$, 0, false, undefined, undefined, false, 0), "<wrong value>")
    assert.equal(render$({presentation$: "Quantity"}, true, allowedTypes$, allowedTypes$[0], false, undefined, undefined, false, allowedTypes$[0]), "Quantity")
    assert.equal(render$(undefined, true, undefined, null, false, undefined, undefined, false, null), "<wrong value>")
    assert.equal(render$(undefined, false, undefined, undefined, false, {data_path$: "Text"}, undefined, false, "Text"), "Text")
    assert.equal(render$(undefined, false, undefined, undefined, false, {data_path$: null}, "Reference caption", false, null), "Reference caption")
    console.log("PASS: an unset characteristic type is blank and an invalid selection still displays its error")
}

checkCharacteristicTypeInput$()

function checkDocumentCharacteristicColumns$() {
    const source$ = readFileSync("src/platform/query/dynamic-view-ui.tsx", "utf8")
    const declarations$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
        .map(node$ => node$.declaration ?? node$)
    const viewClass$ = declarations$.find(node$ => node$.id?.name === "sys_ui_f_dynamic_view")
    const method$ = viewClass$.body.body.find(node$ => node$.key?.name === "has_characteristic_columns_$")
    assert.ok(method$)
    const body$ = stripTypeScriptTypes(`class View { ${source$.slice(method$.start, method$.end).replace(/^private /, "")} }`)
    class Catalog {}
    class Document {}
    class Register {}
    const View = new Function("md_catalog", "md_document", `${body$}\nreturn View;`)(Catalog, Document)
    class CatWithChars extends Catalog { static characteristic_columns$ = true }
    class DocWithChars extends Document { static characteristic_columns$ = true }
    class DocNoChars extends Document { static characteristic_columns$ = false }
    class RegWithChars extends Register { static characteristic_columns$ = true }
    const check = (main_table$, custom_query$ = false) => Object.assign(new View(), {data_path$: {main_table$, custom_query$}}).has_characteristic_columns_$()
    assert.equal(check(CatWithChars), true)
    assert.equal(check(DocWithChars), true)
    assert.equal(check(DocNoChars), false)
    assert.equal(check(DocWithChars, true), false)
    assert.equal(check(RegWithChars), false)
    console.log("PASS: dynamic view enables characteristic columns for md_catalog and md_document only")
}

checkDocumentCharacteristicColumns$()
