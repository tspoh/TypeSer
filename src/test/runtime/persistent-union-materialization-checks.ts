import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecTypes, U} from "src/platform/types/types"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_memory, attr_ref, attr_scalar, attr_scalar_ref_union, attr_scalar_ref_union_list, attr_table, attr_tree, md_memory_object, md_persistent, md_scalar_ref_union, registerType, sys_bool, sys_integer, sys_string} from "src/platform/metadata/metadata"
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {isRef$, type Ref} from "src/platform/runtime/impl-ref"

/** Real materialization/serialization; the isolated codec check covers the private get/save boundary. */
export function checkPersistentUnionMaterialization$(): string[] {
    const passed$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} persistent union checks`)
        passed$.push(name$)
    }
    function rejectsCode$(run$: () => unknown, name$: string) {
        let error$: unknown
        try { run$() } catch (caught$) { error$ = caught$ }
        assert$(error$ instanceof Error && error$.message.includes("16-bit code"), name$)
    }
    class reference_a$ extends md_persistent {static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63201} satisfies SpecStaticValues<typeof reference_a$>)} satisfies MdModelClassSpec<typeof reference_a$>)}
    class reference_b$ extends md_persistent {static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63202} satisfies SpecStaticValues<typeof reference_b$>)} satisfies MdModelClassSpec<typeof reference_b$>)}
    class union$ extends md_scalar_ref_union {
        declare static types$: typeof reference_a$ | typeof reference_b$ | typeof sys_integer | typeof sys_string | typeof sys_bool
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63203} satisfies SpecStaticValues<typeof union$>), types$: () => ([reference_a$, reference_b$, sys_integer, sys_string, sys_bool] satisfies SpecTypes<typeof union$>)} satisfies MdModelClassSpec<typeof union$>)
    }
    class row$ extends md_memory_object {
        declare amount$: number
        declare reference$: Ref<reference_a$>
        declare flexible$: U<typeof union$>
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63204} satisfies SpecStaticValues<typeof row$>), instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, reference$: {role: attr_ref, type: reference_a$, code$: 2}, flexible$: {role: attr_scalar_ref_union, type: union$, code$: 3}} satisfies SpecFields<typeof row$>)} satisfies MdModelClassSpec<typeof row$>)
    }
    class container$ extends md_memory_object {
        declare amount$: number
        declare reference$: Ref<reference_a$>
        declare flexible$: U<typeof union$>
        declare nested$: row$
        declare flexible_values$: attr_list_wrapper<typeof union$>
        declare rows$: attr_table_wrapper<row$>
        declare tree$: attr_tree_wrapper<row$>
        static spec_$ = registerType(this, {
            children$: () => [reference_a$, reference_b$, union$, row$], staticFieldValues$: () => ({code$: 63200} satisfies SpecStaticValues<typeof container$>),
            instanceFields$: () => ({amount$: {role: attr_scalar, type: sys_integer, code$: 1}, reference$: {role: attr_ref, type: reference_a$, code$: 2}, flexible$: {role: attr_scalar_ref_union, type: union$, code$: 3}, nested$: {role: attr_memory, type: row$, code$: 4}, flexible_values$: {role: attr_scalar_ref_union_list, type: union$, code$: 5}, rows$: {role: attr_table, type: row$, code$: 6}, tree$: {role: attr_tree, type: row$, code$: 7}} satisfies SpecFields<typeof container$>),
        } satisfies MdModelClassSpec<typeof container$>)
    }
    initMetadata(container$)
    const ordinary$ = reference_a$.getRef$("01900000-0000-7000-8000-00000000f6e1")
    const predefined$ = reference_b$.getRef$(1)
    const emptyA$ = reference_a$.getRef$()
    const emptyB$ = reference_b$.getRef$()
    const values$: readonly (readonly [unknown, unknown])[] = [
        [null, null], [[0, emptyA$.ref_guid_$], emptyA$],
        [[0, emptyB$.ref_guid_$], emptyB$], [[0, ordinary$.ref_guid_$], ordinary$],
        [[0, predefined$.ref_guid_$], predefined$], [[2, 12], 12], [[2, 0], 0], [[3, ""], ""], [[1, 0], false],
    ]
    for (const [input$, expected$] of values$) {
        const rowJson$ = {amount$: 12, reference$: ordinary$.ref_guid_$, flexible$: input$}
        let object$ = container$.adjust_value$(JSON.parse(JSON.stringify({...rowJson$, nested$: rowJson$, flexible_values$: [null, input$, input$], rows$: [rowJson$], tree$: [rowJson$]})))
        for (let repeat$ = 0; repeat$ < 5; repeat$++) {
            const label$ = `${JSON.stringify(input$)} round ${repeat$}`
            assert$(union$.adjust_value$(input$) === expected$, `Full union canonical value ${label$}`)
            assert$(object$.amount$ === 12 && object$.reference$ === ordinary$ && object$.nested$.reference$ === ordinary$, `Scalar/ref/nested identity ${label$}`)
            assert$(object$.flexible$ === expected$ && object$.nested$.flexible$ === expected$, `Nested union identity ${label$}`)
            const list$ = [...object$.flexible_values$]
            assert$(list$.length === 3 && list$[0].value$ === null && list$.slice(1).every(item$ => item$.value$ === expected$), `Union list positions/identity ${label$}`)
            assert$([...object$.rows$].length === 1 && [...object$.tree$].length === 1 && [...object$.rows$, ...object$.tree$].every(item$ => item$.flexible$ === expected$ && item$.reference$ === ordinary$), `Table/tree identity ${label$}`)
            const wire$ = container$.fields_$.flexible$.valueToJSON$(object$.flexible$, "0")
            assert$(JSON.stringify(wire$) === JSON.stringify(input$), `Null versus selected typed-empty wire ${label$}`)
            if (isRef$(expected$)) assert$(expected$.metadata_$ === (expected$ instanceof reference_a$ ? reference_a$ : reference_b$), `Concrete class token ${label$}`)
            object$.flexible$ = object$.flexible$
            const copy$ = object$.copy_object_$()
            assert$(JSON.stringify(copy$.toJSON("0")) === JSON.stringify(object$.toJSON("0")), `Copy wire ${label$}`)
            object$ = container$.adjust_value$(JSON.parse(JSON.stringify(copy$.toJSON(repeat$ % 2 ? "0" : undefined))))
        }
    }
    const empty$ = row$.adjust_value$(JSON.parse('{"reference$":null}'))
    assert$(empty$.reference$ === emptyA$ && row$.fields_$.reference$.valueToJSON$(empty$.reference$, "0") === null, "Ordinary scalar ref default remains null wire/canonical typed-empty")
    assert$(reference_a$.getRef$(ordinary$.ref_guid_$) === ordinary$ && reference_b$.getRef$(predefined$.ref_guid_$) === predefined$, "Canonical interning remains class-token based")
    for (const code$ of [NaN, Infinity, -Infinity, 0.5, -32769, 65536, null, false, "", "42", [], {}]) {
        class invalidSource$ extends md_persistent {
            static spec_$ = registerType(this, {staticFieldValues$: () => {
                const values$: SpecStaticValues<typeof invalidSource$> = {
                    // @ts-expect-error Deliberately invalid source input tests the runtime admission boundary.
                    code$,
                }
                return values$
            }} satisfies MdModelClassSpec<typeof invalidSource$>)
        }
        rejectsCode$(() => initMetadata(invalidSource$), `init1 rejects source code ${String(code$)} before scalar adjustment/empty GUID allocation`)
        class invalidRuntime$ extends md_persistent {
            static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63205} satisfies SpecStaticValues<typeof invalidRuntime$>)} satisfies MdModelClassSpec<typeof invalidRuntime$>)
        }
        Object.defineProperties(invalidRuntime$, {code$: {value: code$}})
        rejectsCode$(() => initMetadata(invalidRuntime$), `init1 rejects runtime code ${String(code$)} before valid source fallback`)
    }
    for (const code$ of [undefined, 0]) {
        class bootstrap$ extends md_persistent {
            static spec_$ = registerType(this, {staticFieldValues$: () => (code$ === undefined ? {} : {code$} satisfies SpecStaticValues<typeof bootstrap$>)} satisfies MdModelClassSpec<typeof bootstrap$>)
        }
        initMetadata(bootstrap$, true)
        assert$(bootstrap$.code$ === 0 && bootstrap$.getRef$().ref_guid_$ === "00000000-0000-0000-0000-000000000000", `Preview bootstrap code ${String(code$)} retains zero typed-empty`)
        const allocated$ = bootstrap$.getRef$(1)
        assert$(allocated$.ref_guid_$ === "00000000-0000-0000-0000-000000010000" && bootstrap$.getRef$(1) === allocated$, `Preview bootstrap code ${String(code$)} retains compact/canonical Ref`)
    }
    return passed$
}
