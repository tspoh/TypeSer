import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {stripTypeScriptTypes} from "node:module"
import {parse} from "@babel/parser"
import {transformWithOxc} from "vite"

function functionSource$(file$, name$) {
    const source$ = readFileSync(file$, "utf8")
    const declaration$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]}).program.body
        .map(node$ => node$.type === "ExportNamedDeclaration" ? node$.declaration : node$)
        .find(node$ => node$?.type === "FunctionDeclaration" && node$.id.name === name$)
    assert.ok(declaration$, "Exercise the implementation of " + name$)
    return stripTypeScriptTypes(source$.slice(declaration$.start, declaration$.end)) + "\nreturn " + name$
}

async function checkCharacteristicValueEditor$() {
    class DefinitionRef$ {
        requests$ = []
        metadata_$ = {empty_value_$: undefined}

        get_object_$() {
            return new Promise((resolve$, reject$) => this.requests$.push({resolve$, reject$}))
        }
    }

    const isRef$ = value$ => value$ instanceof DefinitionRef$
    const bind$ = new Function("isRef$", "errorMessage$", functionSource$("src/platform/ui/form/system-forms.tsx", "bindCharacteristicValueInput$"))(isRef$, error$ => error$.message)
    class Register$ {}
    class ObjectValueDraft$ { static fields_$ = {value$: {}} }
    const ownerChoice$ = new Function("md_independent_info_register", "sys_ui_characteristic_value_draft", "isRef$", "metadataPathFromParts$",
        functionSource$("src/platform/runtime/choice-parameters.ts", "characteristicOwnerChoice$"))(Register$, ObjectValueDraft$, isRef$, parts$ => parts$)
    const first$ = new DefinitionRef$()
    const second$ = new DefinitionRef$()
    const numericType$ = class Quantity$ {}
    const choicesType$ = class Choices$ { static fields_$ = {owner$: {name$: "owner$"}} }
    const binding$ = {property$: {name$: "property$"}, value$: {name$: "value$"}, choices_type$: choicesType$}
    class PropertyValues$ extends Register$ { static characteristic_editor_$() { return binding$ } }
    const draft$ = {property$: first$, value$: 2, metadata_$: PropertyValues$}
    const input$ = {}
    const propertyPath$ = {property$: true}
    const lifecycle$ = new AbortController()
    let change$
    bind$({parameters$: {main$: draft$}, lifetime_signal_$: lifecycle$.signal,
        use$(path$) { assert.equal(path$, propertyPath$); return callback$ => { change$ = callback$ } }},
        input$, binding$, propertyPath$)
    assert.equal(input$.read_only$, true)
    assert.equal(draft$.value$, 2, "Reading the initial property keeps the stored assignment")

    draft$.property$ = second$
    change$()
    assert.equal(draft$.value$, null, "A different property clears the old assignment")
    assert.equal(input$.choice_parameters$, undefined, "An application union has no attached choice policy")
    first$.requests$[0].resolve$({type$: numericType$})
    await Promise.resolve()
    assert.equal(input$.read_only$, true, "An obsolete request cannot activate the value input")

    second$.requests$[0].resolve$({type$: choicesType$})
    await Promise.resolve()
    assert.equal(input$.read_only$, false)
    assert.equal(input$.type_restriction$, choicesType$)
    assert.deepEqual(ownerChoice$(draft$, binding$.value$, input$.type_restriction$), {
        parameter$: {field$: {root_type$: choicesType$, path$: ["owner$"]}}, values$: [second$], list$: false,
    })
    assert.equal(ownerChoice$(draft$, binding$.property$, choicesType$), undefined)
    const objectDraft$ = Object.assign(new ObjectValueDraft$(), {choices_type$: choicesType$, definition$: second$})
    assert.deepEqual(ownerChoice$(objectDraft$, ObjectValueDraft$.fields_$.value$, choicesType$),
        ownerChoice$(draft$, binding$.value$, choicesType$))

    draft$.property$ = first$
    change$()
    assert.equal(input$.read_only$, true, "A change suspends reference choice until the new definition is read")
    first$.requests$[1].resolve$({type$: numericType$})
    await Promise.resolve()
    assert.equal(input$.type_restriction$, numericType$)
    assert.equal(input$.read_only$, false)
    assert.equal(ownerChoice$(draft$, binding$.value$, numericType$), undefined, "A scalar member has no catalog-owner filter")

    change$()
    first$.requests$[2].reject$(new Error("Cannot load property definition"))
    await new Promise(resolve$ => setImmediate(resolve$))
    assert.equal(input$.input_hint$, "Cannot load property definition", "The system editor presents a definition error as the input hint")
    change$()
    assert.equal(input$.input_hint$, "")
    lifecycle$.abort()
    first$.requests$[3].resolve$({type$: choicesType$})
    await Promise.resolve()
    assert.equal(input$.type_restriction$, numericType$, "Disposing the form prevents a delayed result from changing it")
    assert.equal(input$.read_only$, true)
    console.log("PASS: dependent editor preserves initial value, clears on property change, filters owner, and rejects stale and disposed responses")
}

await checkCharacteristicValueEditor$()

async function checkObjectCharacteristicDraft$() {
    const path$ = "src/platform/runtime/characteristic-object-runtime.ts"
    const source$ = readFileSync(path$, "utf8")
    const declarations$ = parse(source$, {sourceType: "module", plugins: ["typescript"]}).program.body
        .map(node$ => node$.declaration ?? node$)
        .filter(node$ => node$.type === "FunctionDeclaration" || node$.type === "ClassDeclaration")
    const draft$ = declarations$.map(node$ => source$.slice(node$.start, node$.end)).join("\n")
    const {code: body$} = await transformWithOxc(draft$, "fixture.ts")
    class NumberType$ {}
    class Quantity$ extends NumberType$ {}
    const inputs$ = {
        md_persistent: class P$ {}, md_boolean: class B$ {}, md_number: NumberType$,
        md_string: class S$ {}, md_temporal: class T$ {},
        metadataTypeRoot$: type$ => type$, isRef$: () => false,
        sys_any_scalar_ref_union: {adjust_value$: value$ => value$},
        sys_characteristic_definition_ref: {adjust_value$: value$ => value$},
        sys_ui_characteristic_value_draft: {
            adjust_value$: value$ => value$,
            fields_$: {value$: {valueToJSON$: value$ => value$ == null ? null : [2, value$]}},
        },
        applyPreparedReferencePresentations$: () => {},
    }
    const Model$ = new Function(...Object.keys(inputs$), body$ + "\nreturn ObjectCharacteristicValuesDraft$;")(
        ...Object.values(inputs$),
    )
    const object$ = {metadata_$: {}, ref$: {}, version$: 1}
    const model$ = new Model$(object$)
    const definition$ = (ref$, value$, token$) =>
        ({ref$, title$: ref$, value_type$: Quantity$, choices_type$: null, token$, value$})
    const scope$ = (...entries$) => model$.receive_$({entries$, ref$: object$.ref$, version$: object$.version$})
    const lifetime$ = new AbortController()
    scope$(definition$("Mass", 2, "mass-token"), definition$("Length", null, null))
    assert.equal(model$.write_$(lifetime$.signal), undefined, "Merely loading a missing value sends no change")
    model$.records_$.Mass.value$ = 0
    model$.records_$.Length.value$ = 3
    scope$(definition$("Mass", 2, "mass-token"))
    assert.equal(model$.records_$.Mass.value$, 0)
    scope$(definition$("Mass", 2, "mass-token"), definition$("Length", null, null))
    assert.equal(model$.records_$.Length.value$, 3)
    const pending$ = model$.write_$(lifetime$.signal)
    assert.deepEqual(pending$.changes$, [
        {"1": "Mass", "2": [2, 0], "3": "mass-token"},
        {"1": "Length", "2": [2, 3], "3": null},
    ])
    assert.throws(() => pending$.prepare_commit_$([{"1": "Other", "2": [2, 0], "3": null}, {}]), /does not match/)
    model$.records_$.Mass.value$ = null
    pending$.prepare_commit_$([
        {"1": "Mass", "2": [2, 0], "3": "saved-zero"},
        {"1": "Length", "2": [2, 3], "3": "saved-length"},
    ])()
    assert.deepEqual(model$.write_$(lifetime$.signal).changes$, [{"1": "Mass", "2": null, "3": "saved-zero"}])
    const cancelled$ = model$.write_$(lifetime$.signal).prepare_commit_$([{"1": "Mass", "2": null, "3": null}])
    lifetime$.abort()
    cancelled$()
    assert.deepEqual(model$.write_$(lifetime$.signal).changes$, [{"1": "Mass", "2": null, "3": "saved-zero"}])
    console.log("PASS: object characteristics retain drafts by definition across scopes and rebase only admitted changes")
}

await checkObjectCharacteristicDraft$()

function checkStandardObjectFieldOwnership$() {
    const source$ = readFileSync("src/platform/ui/form/system-forms.tsx", "utf8")
    const syntax$ = parse(source$, {sourceType: "module", plugins: ["typescript", "jsx"]})
    const formClass$ = syntax$.program.body.find(node$ => node$.declaration?.id?.name === "sys_ui_memory_object_properties")
    const render$ = formClass$?.declaration.body.body.find(node$ => node$.key?.name === "render_form_$")
    const selection$ = render$?.body.body.flatMap(node$ => node$.declarations ?? [])
        .find(node$ => node$.id.name === "visibleFields$")?.init
    assert.ok(selection$, "Check the actual automatic form field selection")
    const visible$ = new Function("form$", "parameters$", "valuesIncludingInherited", "isAutoObjectFieldVisible$", "objectIsFolder$", "value_list_item_any", "fieldInputProperties$",
        `return (${source$.slice(selection$.start, selection$.end)});`)
    const descriptor$ = name$ => ({name$})
    const auxiliary$ = descriptor$("characteristic_values_$")
    const alias$ = descriptor$("characteristic_values$")
    const cases$ = [
        ["description$", "kind$"],
        ["object$", "property$", "value$"],
    ]
    for (const names$ of cases$) {
        const fields$ = Object.fromEntries(names$.map(name$ => [name$, descriptor$(name$)]))
        const form$ = {metadata_$: {fields_$: {...fields$, characteristic_values_$: auxiliary$, characteristic_values$: alias$}}}
        const parameters$ = {main$: {metadata_$: {fields_$: fields$}}}
        assert.deepEqual(visible$(form$, parameters$, Object.values, () => true, object$ => object$.is_group$ === true, class ValueListItem {}, undefined).map(field$ => field$.name$), names$)
    }
    console.log("PASS: generated object and register forms enumerate only their own model descriptors")
}

checkStandardObjectFieldOwnership$()

function checkQualifiedCharacteristicStringsAndNumbers$() {
    class ScalarUnion {}
    class StringType {}
    class NumberType {}
    class SysInteger extends NumberType {}
    class Text extends StringType {}
    class Notes extends StringType {}
    class FixedCode extends StringType {}
    class BaseNumber extends NumberType { static digit_count$ = 15; static precision$ = 5 }
    class NarrowAmount extends NumberType { static digit_count$ = 12; static precision$ = 2; static min_value$ = 0; static max_value$ = 100000 }
    class NarrowInt extends NumberType { static digit_count$ = 6; static precision$ = 0 }
    class TooManyDecimals extends NumberType { static digit_count$ = 10; static precision$ = 6 }
    class TooManyIntDigits extends NumberType { static digit_count$ = 12; static precision$ = 0 }
    class TooWideMin extends NumberType { static digit_count$ = 5; static precision$ = 0; static min_value$ = -10; static max_value$ = 10 }
    class UnsignedBase extends NumberType { static digit_count$ = 10; static precision$ = 2; static mode$ = "unsigned" }
    class Values extends ScalarUnion {
        static types_$ = [Text, BaseNumber]
        static type_string_$ = Text
        static type_number_$ = BaseNumber
        static characteristic_string_types$ = [{value$: Notes}, {value$: FixedCode}]
        static characteristic_number_types$ = [{value$: NarrowAmount}, {value$: NarrowInt}, {value$: SysInteger}]
    }
    const validateNumberQualifier$ = (v, q, c) => {
        if (v === undefined) return
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new Error(`${q} invalid: ${c}`)
        if (v > 15) throw new Error(`${q} > 15: ${c}`)
    }
    const effectiveNumberQualifiers$ = t => {
        const {digit_count$ = 0, precision$ = 0} = t
        validateNumberQualifier$(digit_count$, "digit_count$", t.name)
        validateNumberQualifier$(precision$, "precision$", t.name)
        if (!digit_count$) return {digit_count$: 10, precision$: 0}
        if (precision$ > digit_count$) throw new Error(`precision > digit_count: ${t.name}`)
        return {digit_count$, precision$}
    }
    const bounds = new Function("sys_integer", "sys_number_mode", "effectiveNumberQualifiers$",
        functionSource$("src/platform/metadata/impl-attr.ts", "characteristicNumberBounds$"))(
        SysInteger, {unsigned$: "unsigned"}, effectiveNumberQualifiers$,
    )
    const choices = new Function("md_scalar_ref_union", "md_string", "sys_string", "md_number", "characteristicNumberBounds$",
        functionSource$("src/platform/metadata/impl-attr.ts", "characteristicTypeChoices$"))(
        ScalarUnion, StringType, Text, NumberType, bounds,
    )
    const field = {name$: "type$", value_type$: Values}
    assert.deepEqual(choices(field), [Text, BaseNumber, Notes, FixedCode, NarrowAmount, NarrowInt, SysInteger])
    assert.deepEqual(Values.types_$, [Text, BaseNumber])
    Values.type_string_$ = Notes
    assert.throws(() => choices(field), /unrestricted string storage/)
    Values.type_string_$ = Text
    Values.characteristic_string_types$.push({value$: FixedCode})
    assert.throws(() => choices(field), /repeated characteristic string type/)
    Values.characteristic_string_types$.pop()

    // Negative number nesting cases (T-10)
    Values.characteristic_number_types$ = [{value$: TooManyDecimals}]
    assert.throws(() => choices(field), /does not fit inside/)
    Values.characteristic_number_types$ = [{value$: TooManyIntDigits}]
    assert.throws(() => choices(field), /does not fit inside/)
    Values.characteristic_number_types$ = [{value$: BaseNumber}]
    assert.throws(() => choices(field), /repeated characteristic number type/)
    Values.characteristic_number_types$ = [{value$: NarrowInt}, {value$: NarrowInt}]
    assert.throws(() => choices(field), /repeated characteristic number type/)
    Values.type_number_$ = undefined
    Values.characteristic_number_types$ = [{value$: NarrowInt}]
    assert.throws(() => choices(field), /requires a base md_number member/)
    Values.type_number_$ = UnsignedBase
    Values.characteristic_number_types$ = [{value$: TooWideMin}]
    assert.throws(() => choices(field), /does not fit inside/)
    Values.characteristic_number_types$ = [{value$: NarrowAmount}]
    assert.throws(() => choices(field), /does not fit inside/, "NarrowAmount int_digits=10 > UnsignedBase int_digits=8")
    class UnsignedNarrow extends NumberType { static digit_count$ = 6; static precision$ = 2; static mode$ = "unsigned" }
    Values.characteristic_number_types$ = [{value$: UnsignedNarrow}]
    assert.deepEqual(choices(field), [Text, BaseNumber, Notes, FixedCode, UnsignedNarrow])
    console.log("PASS: one storage string and one storage number support nested, selectable characteristic types")
}

checkQualifiedCharacteristicStringsAndNumbers$()

{
    const clear = new Function(functionSource$("src/platform/ui/field/field-input/FieldInputJSX.tsx","fieldCanClearValue$"))()
    for (const [value,boolean] of [[false,true],[true,true],[0,false],["",false],[{ref_guid_$:"00000000-0000-0000-0000-000000000000"},false]]) {
        assert.equal(clear(true,value,false,boolean),true,"Any assigned scalar/reference union value can return to its type picker")
    }
    assert.equal(clear(true,null,false,true),false)
    assert.equal(clear(true,undefined,false,false),false)
    assert.equal(clear(false,false,false,true),false)
    assert.equal(clear(false,false,true,true),false,"A plain boolean already at its default cannot be cleared")
    assert.equal(clear(false,true,true,true),true)
}
