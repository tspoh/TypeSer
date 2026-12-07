import type {MdModelClassSpec, N, SpecFields, SpecStaticValues, SpecTypes, U} from "src/platform/types/types"
import {formatNumber$, numberFixedText$, parseNumberFormat$} from "src/platform/core/format"
import {STORE_PATH} from "src/platform/core/constants"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_memory, attr_scalar, attr_scalar_list, attr_scalar_ref_union, attr_scalar_ref_union_list, attr_table, attr_tree, md_memory_object, md_number, md_scalar_ref_union, registerType, sys_string} from "src/platform/metadata/metadata"
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {validateConfigurationSave$} from "src/platform/configurator/save-validation"
import {numberRuntimeQualifiers$} from "src/platform/metadata/impl-metadata"
import {numberingCodeType$} from "src/platform/configurator/document-numbering"

/** Real descriptor initialization/accessors/copy/JSON round trips; no server requests or persisted changes. */
export function checkNumberMaterialization$(): string[] {
    const passed$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} numeric checks`)
        passed$.push(name$)
    }
    function rejects$(run$: () => unknown, message$: string, name$: string) {
        let error$: unknown
        try {run$()} catch (caught$) {error$ = caught$}
        assert$(error$ instanceof Error && error$.message.includes(message$), name$)
    }
    rejects$(() => numberFixedText$(1, 16), "Invalid number precision", "Fixed-scale text rejects precision 16")
    rejects$(() => formatNumber$(0, 16, parseNumberFormat$("zero=''")), "Invalid number precision", "A custom zero display still validates its scale")
    const scenarios$: {digits$: number, precision$: number, min$?: number, max$?: number, values$: readonly (readonly [unknown, number])[]}[] = [
        {digits$: 6, precision$: 2, values$: [
            [0.29, 0.29], [0.58, 0.58], [1.13, 1.13], [8.03, 8.03],
            [-0.29, -0.29], [-0.58, -0.58], [-1.13, -1.13], [-8.03, -8.03],
            [0.2899999999999999, 0.28], [-0.2899999999999999, -0.28],
            [0.29000000000000004, 0.29], [-0.29000000000000004, -0.29],
            [1.239, 1.23], [-1.239, -1.23], [9.9999, 9.99], [-9.9999, -9.99],
            [9999.99, 9999.99], [-9999.99, -9999.99], [1e10, 9999.99], [-1e10, -9999.99],
            [1e-7, 0], [-1e-7, 0], ["1.239e2", 123.9], ["-.58", -0.58],
            [0, 0], [-0, 0], [null, 0], [undefined, 0], ["", 0], ["invalid", 0], [NaN, 0], [Infinity, 0], [-Infinity, 0],
        ]},
        {digits$: 3, precision$: 0, values$: [[12.99, 12], [-12.99, -12], [999, 999], [-999, -999], [1000, 999], [-1000, -999]]},
        {digits$: 2, precision$: 2, values$: [[0.99, 0.99], [-0.99, -0.99], [1, 0.99], [-1, -0.99], [0.00999, 0], [-0.00999, 0]]},
        ...[0, 2, 3, 5, 10, 15].map(precision$ => {
            const integer$ = "9".repeat(15 - precision$) || "0"
            const last$ = integer$ + (precision$ ? "." + "9".repeat(precision$) : "")
            const maximum$ = Number(last$)
            const previous$ = Number(last$.slice(0, -1) + "8")
            const overflow$ = 10 ** (15 - precision$)
            assert$(previous$ < maximum$ && maximum$ < overflow$, `Distinct upper neighbors at numeric(15,${precision$})`)
            return {digits$: 15, precision$, values$: [
                [previous$, previous$], [maximum$, maximum$], [overflow$, maximum$],
                [-previous$, -previous$], [-maximum$, -maximum$], [-overflow$, -maximum$],
            ] as const}
        }),
        {digits$: 15, precision$: 15, values$: [[1e-15, 1e-15], [-1e-15, -1e-15], [1.29e-15, 1e-15], [-1.29e-15, -1e-15], [1e-16, 0], [-1e-16, 0]]},
        {digits$: 6, precision$: 2, min$: -12, max$: 12, values$: [[-13, -12], [13, 12], [-11.239, -11.23], [11.239, 11.23], [null, 0]]},
        // Zero digit_count means the existing default integer descriptor, including ignoring valid precision.
        {digits$: 0, precision$: 15, values$: [[1.29, 1], [-1.29, -1], [1e10, 9999999999], [-1e10, -9999999999]]},
    ]
    for (const [index$, scenario$] of scenarios$.entries()) {
        const {digits$, precision$, min$, max$, values$} = scenario$
        const code$ = 63000 + index$ * 10
        class numeric$ extends md_number {
            static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: code$ + 1, digit_count$: digits$, precision$: precision$, min_value$: min$, max_value$: max$} satisfies SpecStaticValues<typeof numeric$>)} satisfies MdModelClassSpec<typeof numeric$>)
        }
        class union$ extends md_scalar_ref_union {
            declare static types$: typeof numeric$ | typeof sys_string
            static spec_$ = registerType(this, {
                staticFieldValues$: () => ({code$: code$ + 2} satisfies SpecStaticValues<typeof union$>),
                types$: () => ([numeric$, sys_string] satisfies SpecTypes<typeof union$>),
            } satisfies MdModelClassSpec<typeof union$>)
        }
        class nested$ extends md_memory_object {
            declare amount$: N<typeof numeric$>
            declare flexible$: U<typeof union$>
            static spec_$ = registerType(this, {
                staticFieldValues$: () => ({code$: code$ + 3} satisfies SpecStaticValues<typeof nested$>),
                instanceFields$: () => ({amount$: {role: attr_scalar, type: numeric$, code$: 1}, flexible$: {role: attr_scalar_ref_union, type: union$, code$: 2}} satisfies SpecFields<typeof nested$>),
            } satisfies MdModelClassSpec<typeof nested$>)
        }
        class container$ extends md_memory_object {
            declare amount$: N<typeof numeric$>
            declare flexible$: U<typeof union$>
            declare nested$: nested$
            declare amounts$: attr_list_wrapper<typeof numeric$>
            declare flexible_values$: attr_list_wrapper<typeof union$>
            declare rows$: attr_table_wrapper<nested$>
            declare tree$: attr_tree_wrapper<nested$>
            static spec_$ = registerType(this, {
                children$: () => [numeric$, union$, nested$],
                staticFieldValues$: () => ({code$} satisfies SpecStaticValues<typeof container$>),
                instanceFields$: () => ({
                    amount$: {role: attr_scalar, type: numeric$, code$: 1}, flexible$: {role: attr_scalar_ref_union, type: union$, code$: 2},
                    nested$: {role: attr_memory, type: nested$, code$: 3}, amounts$: {role: attr_scalar_list, type: numeric$, code$: 4},
                    flexible_values$: {role: attr_scalar_ref_union_list, type: union$, code$: 5}, rows$: {role: attr_table, type: nested$, code$: 6}, tree$: {role: attr_tree, type: nested$, code$: 7},
                } satisfies SpecFields<typeof container$>),
            } satisfies MdModelClassSpec<typeof container$>)
        }
        initMetadata(container$)
        const qualifiers$ = numberRuntimeQualifiers$(numeric$)
        assert$(numberingCodeType$(numeric$) === (qualifiers$.precision$ === 0), `Numbering type for p=${digits$}, s=${precision$}`)
        assert$(qualifiers$.digit_count$ === (digits$ || 10) && qualifiers$.precision$ === (digits$ ? precision$ : 0), `Qualifiers p=${digits$}, s=${precision$}`)
        for (const [input$, expected$] of values$) {
            const label$ = `p=${digits$}, s=${precision$}, input=${String(input$)}`
            let scalar$ = numeric$.adjust_value$(input$)
            // Ordinary numeric JSON selects the numeric branch; nonnumeric/default input uses the explicit tag.
            const numberInput$ = Number(input$)
            const unionInput$ = [2, Number.isFinite(numberInput$) ? numberInput$ : 0]
            let unionValue$ = union$.adjust_value$(unionInput$)
            let object$ = container$.adjust_value$(JSON.parse(JSON.stringify({amount$: input$, flexible$: unionInput$, nested$: {amount$: input$, flexible$: unionInput$}, amounts$: [input$, null, input$], flexible_values$: [unionInput$, unionInput$], rows$: [{amount$: input$, flexible$: unionInput$}], tree$: [{amount$: input$, flexible$: unionInput$}]})))
            for (let repeat$ = 0; repeat$ < 5; repeat$++) {
                assert$(typeof scalar$ === "number" && scalar$ === expected$, `Scalar ${label$} round ${repeat$}`)
                assert$(typeof unionValue$ === "number" && unionValue$ === expected$, `Union ${label$} round ${repeat$}`)
                assert$(typeof object$.amount$ === "number" && object$.amount$ === expected$ && object$.nested$.amount$ === expected$ && object$.flexible$ === expected$ && object$.nested$.flexible$ === expected$, `Nested ${label$} round ${repeat$}`)
                assert$([...object$.amounts$].every((row$, slot$) => row$.value$ === (slot$ === 1 ? 0 : expected$)) && [...object$.amounts$].length === 3 && [...object$.flexible_values$].length === 2 && [...object$.flexible_values$].every(row$ => row$.value$ === expected$), `Collections ${label$} round ${repeat$}`)
                assert$([...object$.rows$].length === 1 && [...object$.tree$].length === 1 && [...object$.rows$, ...object$.tree$].every(row$ => row$.amount$ === expected$ && row$.flexible$ === expected$), `Table/tree ${label$} round ${repeat$}`)
                object$.amount$ = object$.amount$
                object$.nested$.amount$ = object$.nested$.amount$
                scalar$ = numeric$.adjust_value$(JSON.parse(JSON.stringify(scalar$)))
                unionValue$ = union$.adjust_value$(container$.fields_$.flexible$.valueToJSON$(unionValue$, "0"))
                const copy$ = object$.copy_object_$()
                assert$(JSON.stringify(copy$.toJSON("0")) === JSON.stringify(object$.toJSON("0")), `copy_object_$ wire ${label$} round ${repeat$}`)
                object$ = container$.adjust_value$(JSON.parse(JSON.stringify(copy$.toJSON(repeat$ % 2 ? "0" : undefined))))
            }
        }
    }
    for (const key$ of ["digit_count$", "precision$"] as const) {
        for (const value$ of [-1, -0.1, 0.5, NaN, Infinity, -Infinity, null, "2"]) {
            class invalid$ extends md_number {
                // Deliberately invalid raw source boundary: must fail before sys_integer hydration.
                static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63200, digit_count$: 6, precision$: 2, [key$]: value$})})
            }
            rejects$(() => initMetadata(invalid$), `${key$} must be a finite non-negative integer`, `Source rejects ${key$}=${String(value$)} before sys_integer adjustment`)
            class raw$ extends md_number {}
            Object.defineProperties(raw$, {[STORE_PATH]: {value: {}}, digit_count$: {value: key$ === "digit_count$" ? value$ : 6}, precision$: {value: key$ === "precision$" ? value$ : 2}})
            rejects$(() => numberRuntimeQualifiers$(raw$), `${key$} must be a finite non-negative integer`, `Compiler rejects ${key$}=${String(value$)}`)
        }
    }
    for (const [digits$, precision$, message$] of [[16, 0, "digit_count > 15"], [29, 0, "digit_count > 15"], [15, 16, "precision > 15"], [0, 16, "precision > 15"], [2, 3, "precision > digit_count"]] as const) {
        class invalid$ extends md_number {static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63201, digit_count$: digits$, precision$: precision$} satisfies SpecStaticValues<typeof invalid$>)} satisfies MdModelClassSpec<typeof invalid$>)}
        rejects$(() => initMetadata(invalid$), message$, `Existing limits p=${digits$}, s=${precision$}`)
    }
    class draft$ extends md_number {
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63204, digit_count$: 15, precision$: 5})})
    }
    initMetadata(draft$, true)
    const snapshot$ = [{class$: draft$, fields$: [], values$: []}]
    validateConfigurationSave$(snapshot$)
    const settings$ = draft$ as {digit_count$: number, precision$: number}
    settings$.digit_count$ = 16
    rejects$(() => validateConfigurationSave$(snapshot$), "digit_count > 15", "An edited digit count is rejected before saving")
    settings$.digit_count$ = 4
    rejects$(() => validateConfigurationSave$(snapshot$), "precision > digit_count", "An edited scale is rejected before saving")
    class default$ extends md_number {static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63202, digit_count$: undefined, precision$: undefined} satisfies SpecStaticValues<typeof default$>)} satisfies MdModelClassSpec<typeof default$>)}
    initMetadata(default$)
    assert$(numberRuntimeQualifiers$(default$).digit_count$ === 10 && numberRuntimeQualifiers$(default$).precision$ === 0 && default$.adjust_value$(-12.99) === -12, "Undefined qualifiers preserve default integer behavior")
    class ordinary$ extends md_memory_object {
        declare static readonly precision$: number
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63203, precision$: -1} satisfies SpecStaticValues<typeof ordinary$>), staticFields$: () => ({precision$: {role: attr_scalar, type: default$}})} satisfies MdModelClassSpec<typeof ordinary$>)
    }
    // A same-named field on an ordinary object is outside the Number qualifier contract.
    initMetadata(ordinary$)
    assert$(ordinary$.precision$ === -1, "Same-named ordinary object field is unaffected")
    return passed$
}
