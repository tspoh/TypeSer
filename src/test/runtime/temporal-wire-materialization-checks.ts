import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecTypes, T, U} from "src/platform/types/types"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {attr_memory, attr_scalar, attr_scalar_list, attr_scalar_ref_union, attr_scalar_ref_union_list, attr_table, attr_tree, md_memory_object, md_scalar_ref_union, registerType, sys_data_time, sys_string, sys_timestamp} from "src/platform/metadata/metadata"
import type {attr_list_wrapper, attr_table_wrapper, attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import {normalizeServerTemporalJson$} from "src/platform/runtime/server-temporal-wire"
import {materializeServerFieldValue$} from "src/platform/runtime/server-value-runtime"
import {standardAttributeIds} from "src/platform/core/constants"

/** Server boundaries plus real descriptors; isolated codec checks execute private operation decoders. */
export function checkTemporalWireMaterialization$(): string[] {
    const passed$: string[] = []
    function assert$(condition$: unknown, name$: string) {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} temporal wire checks`)
        passed$.push(name$)
    }
    class union$ extends md_scalar_ref_union {
        declare static types$: typeof sys_timestamp | typeof sys_string
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63301} satisfies SpecStaticValues<typeof union$>), types$: () => ([sys_timestamp, sys_string] satisfies SpecTypes<typeof union$>)} satisfies MdModelClassSpec<typeof union$>)
    }
    class row$ extends md_memory_object {
        declare instant$: T<typeof sys_timestamp>
        declare flexible$: U<typeof union$>
        declare date_time$: T<typeof sys_data_time>
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63302} satisfies SpecStaticValues<typeof row$>), instanceFields$: () => ({instant$: {role: attr_scalar, type: sys_timestamp, code$: 1}, flexible$: {role: attr_scalar_ref_union, type: union$, code$: 2}, date_time$: {role: attr_scalar, type: sys_data_time, code$: 8}} satisfies SpecFields<typeof row$>)} satisfies MdModelClassSpec<typeof row$>)
    }
    class container$ extends md_memory_object {
        declare instant$: T<typeof sys_timestamp>
        declare flexible$: U<typeof union$>
        declare date_time$: T<typeof sys_data_time>
        declare nested$: row$
        declare instants$: attr_list_wrapper<typeof sys_timestamp>
        declare flexible_values$: attr_list_wrapper<typeof union$>
        declare rows$: attr_table_wrapper<row$>
        declare tree$: attr_tree_wrapper<row$>
        static spec_$ = registerType(this, {
            children$: () => [union$, row$], staticFieldValues$: () => ({code$: 63300} satisfies SpecStaticValues<typeof container$>),
            instanceFields$: () => ({instant$: {role: attr_scalar, type: sys_timestamp, code$: 1}, flexible$: {role: attr_scalar_ref_union, type: union$, code$: 2}, date_time$: {role: attr_scalar, type: sys_data_time, code$: 8}, nested$: {role: attr_memory, type: row$, code$: 3}, instants$: {role: attr_scalar_list, type: sys_timestamp, code$: 4}, flexible_values$: {role: attr_scalar_ref_union_list, type: union$, code$: 5}, rows$: {role: attr_table, type: row$, code$: 6}, tree$: {role: attr_tree, type: row$, code$: 7}} satisfies SpecFields<typeof container$>),
        } satisfies MdModelClassSpec<typeof container$>)
    }
    initMetadata(container$)
    const cases$: readonly (readonly [string, string])[] = [
        ["2026-01-02T12:00:00", "2026-01-02T12:00:00.000Z"],
        ["2026-07-02 12:00:00", "2026-07-02T12:00:00.000Z"],
        ["0001-01-01T00:00:00", "0001-01-01T00:00:00.000Z"],
        ["2026-07-02T12:00:00.123", "2026-07-02T12:00:00.123Z"],
        ["2026-07-02T12:00:00Z", "2026-07-02T12:00:00.000Z"],
        ["2026-01-02T12:00:00-05:00", "2026-01-02T17:00:00.000Z"],
        ["2026-07-02T12:00:00-04:00", "2026-07-02T16:00:00.000Z"],
        ["2024-02-29T23:59:59.999Z", "2024-02-29T23:59:59.999Z"],
    ]
    for (const [input$, expected$] of cases$) {
        const rowJson$ = {"1": input$, "2": [4, input$], "8": input$}
        const json$ = {...rowJson$, "3": rowJson$, "4": [input$, null, input$], "5": [[4, input$], null], "6": [rowJson$], "7": [rowJson$, {...rowJson$, [standardAttributeIds.parent_id$]: 1}]}
        const before$ = JSON.stringify(json$)
        const normalized$ = normalizeServerTemporalJson$(container$, json$, "fixture")
        assert$(JSON.stringify(json$) === before$, `Server normalization preserves input ${input$}`)
        let object$ = container$.adjust_value$(normalized$ as never)
        const names$ = Object.fromEntries(Object.entries(json$).map(([id$, value$]) => {
            const field$ = Object.values(container$.fields_$).find(field$ => field$.code$ === Number(id$))!
            return [field$.name$, materializeServerFieldValue$(field$, value$, new Map(), field$.name$, container$)]
        }))
        const materialized$ = container$.adjust_value$(names$ as never)
        assert$(materialized$.instant$.toISOString() === expected$ && (materialized$.flexible$ as Date).toISOString() === expected$, `Server-value materializer scalar/full union ${input$}`)
        assert$(JSON.stringify(materialized$.toJSON("0")) === JSON.stringify(object$.toJSON("0")), `Server channels equivalent recursive materialization ${input$}`)
        assert$(JSON.stringify(json$) === before$, `Server-value materializer preserves input ${input$}`)
        const dateTimeExpected$ = expected$.replace(/\.\d{3}Z$/, ".000Z")
        for (let repeat$ = 0; repeat$ < 5; repeat$++) {
            const label$ = `${input$} round ${repeat$}`
            assert$(object$.instant$.toISOString() === expected$ && (object$.flexible$ as Date).toISOString() === expected$, `Scalar/full union UTC ${label$}`)
            assert$(object$.nested$.instant$.toISOString() === expected$ && (object$.nested$.flexible$ as Date).toISOString() === expected$, `Nested UTC ${label$}`)
            assert$(object$.date_time$.toISOString() === dateTimeExpected$ && object$.nested$.date_time$.toISOString() === dateTimeExpected$, `DateTime component truncation ${label$}`)
            assert$([...object$.instants$].length === 3 && [...object$.instants$].every((row$, index$) => row$.value$.toISOString() === (index$ === 1 ? "0001-01-01T00:00:00.000Z" : expected$)), `Scalar list UTC/default ${label$}`)
            assert$([...object$.flexible_values$].length === 2 && [...object$.flexible_values$].every((row$, index$) => index$ === 1 ? row$.value$ === null : (row$.value$ as Date).toISOString() === expected$), `Full union list UTC/null ${label$}`)
            const treeRows$ = [...object$.tree$.iterate(true)]
            assert$([...object$.rows$].length === 1 && treeRows$.length === 2 && [...object$.rows$, ...treeRows$].every(row$ => row$.instant$.toISOString() === expected$ && (row$.flexible$ as Date).toISOString() === expected$), `Table/tree UTC ${label$}`)
            assert$([...object$.tree$].length === 1 && treeRows$[1].parentRow === treeRows$[0], `Tree hierarchy preserved ${label$}`)
            const copy$ = object$.copy_object_$()
            assert$(JSON.stringify(copy$.toJSON("0")) === JSON.stringify(object$.toJSON("0")), `Copy keeps temporal wire ${label$}`)
            object$ = container$.adjust_value$(JSON.parse(JSON.stringify(copy$.toJSON(repeat$ % 2 ? "0" : undefined))))
        }
    }
    assert$(union$.adjust_value$(null) === null, "Null full union remains no selection")
    return passed$
}
