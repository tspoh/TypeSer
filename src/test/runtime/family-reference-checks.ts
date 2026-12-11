import {materializeServerRoleValue$} from "src/platform/runtime/server-value-runtime"
import {
    attr_ref_union, attr_scalar_ref_union, md_catalog, md_characteristic_type_plan, md_document, md_enum, md_memory_object, md_memory_union, md_metadata, md_persistent, md_ref_union,
    md_scalar_ref_union, sys_any_catalog_ref, sys_any_document_ref, sys_any_enum_ref, sys_any_ref,
    sys_characteristic_definition_ref, sys_event_log_entry, sys_register_recorder_ref, sys_string, type Md_union,
} from "src/platform/metadata/metadata"
import type {RU, U} from "src/platform/types/types"
import {persistentReferenceGetObject$} from "src/platform/runtime/persistent-runtime-api"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {expandUnionMemberTypes$} from "src/platform/metadata/reference-family"
import {isValidRecorderType$} from "src/platform/metadata/recorder-register"
import {md_dynamic_view} from "src/platform/query/dynamic-view"

export async function checkFamilyReferenceUnions$(): Promise<string[]> {
    class doc extends md_document {static spec_$ = {staticFieldValues$: () => ({code$: 501})}}
    class other_doc extends md_document {static spec_$ = {staticFieldValues$: () => ({code$: 501})}}
    class catalog extends md_catalog {
        declare document$: RU<typeof sys_any_document_ref>
        declare variant$: U<typeof scalar>
        static spec_$ = {staticFieldValues$: () => ({code$: 502}), instanceFields$: () => ({
            document$: {role: attr_ref_union, type: sys_any_document_ref, code$: 1},
            variant$: {role: attr_scalar_ref_union, type: scalar, code$: 2},
        })}
    }
    class kind extends md_enum {static spec_$ = {staticFieldValues$: () => ({code$: 503})}}
    class plan extends md_characteristic_type_plan {static spec_$ = {staticFieldValues$: () => ({code$: 504})}}
    class mixed extends md_ref_union {static spec_$ = {types$: () => [catalog, md_document, doc]}}
    class scalar extends md_scalar_ref_union {static spec_$ = {types$: () => [sys_string, md_document]}}
    class note extends md_memory_object {static spec_$ = {}}
    class notes extends md_memory_union {static spec_$ = {types$: () => [note]}}
    class config extends md_metadata {static spec_$ = {children$: () => [doc, catalog, kind, plan, mixed, scalar, note, notes]}}
    class other extends md_metadata {static spec_$ = {children$: () => [other_doc]}}
    initMetadata(config)
    initMetadata(other)
    const passed$: string[] = []
    function check$(condition$: boolean, label$: string) {
        if (!condition$) throw new Error(label$)
        passed$.push(label$)
    }
    check$(notes.adjust_value$(note.adjust_value$()) instanceof note, "A memory-union value retains its memory-object branch")
    const cases$: [Md_union, (typeof md_persistent)[]][] = [
        [sys_any_document_ref, [doc]], [sys_register_recorder_ref, [doc]], [sys_any_catalog_ref, [catalog]],
        [sys_any_enum_ref, [kind]], [sys_any_ref, [doc, catalog, kind, plan]], [mixed, [catalog, doc]],
        [sys_characteristic_definition_ref, [plan]], [scalar, [doc]],
    ]
    for (const [union$, expected$] of cases$) {
        const types$ = expandUnionMemberTypes$(union$, config)
        check$(types$.length === expected$.length + Number(union$ === scalar) &&
            expected$.every(type$ => types$.includes(type$)), union$.name + " expands its declared families once")
        for (const type$ of [doc, catalog, kind, plan, sys_event_log_entry]) {
            const ref$ = type$.getRef$("019afe10-0000-7000-8000-00000000" + (type$.code$ & 0xffff).toString(16).padStart(4, "0"))
            const accept$ = expected$.includes(type$)
            const values$ = union$ === sys_characteristic_definition_ref ? [ref$, ref$.ref_guid_$] :
                union$ === scalar ? [ref$, [0, ref$.ref_guid_$]] : [ref$, ref$.ref_guid_$, [0, ref$.ref_guid_$]]
            for (const input$ of values$) {
                let value$: unknown
                try { value$ = union$.adjust_value$(input$ as never, config) }
                catch (error$) {
                    if (union$ !== sys_characteristic_definition_ref || accept$) throw error$
                    value$ = null
                }
                check$(value$ === (accept$ ? ref$ : null), union$.name + " materializes " + type$.name)
            }
        }
    }
    check$(sys_any_document_ref.adjust_value$(other_doc.getRef$(), config) === null, "A typed ref from another configuration is rejected")
    check$(Object.is(sys_any_document_ref.adjust_value$(doc.getRef$().ref_guid_$, other), other_doc.getRef$()),
        "The active root resolves matching suffixes independently")
    check$(scalar.adjust_value$([3, "text"], config) === "text" && scalar.adjust_value$([3, ""], config) === "",
        "The string branch keeps both text and typed empty values")
    check$(!isValidRecorderType$(sys_register_recorder_ref) && !isValidRecorderType$(sys_any_document_ref) &&
        !isValidRecorderType$(mixed) && isValidRecorderType$(doc), "A register requires an explicitly finite document list")
    const objectRef$ = catalog.getRef$("019afe10-0000-7000-8000-0000000001f6")
    const docRef$ = doc.getRef$("019afe10-0000-7000-8000-0000000001f5")
    const listValues$: unknown[] = []
    const view$ = {
        metadata_$: catalog,
        data_parameters$: [{name$: "docs", value_type$: doc, value_list_allowed$: true}],
        parameters$: {items$: [{parameter$: {name$: "docs"}, value_list$: {
            clear: () => { listValues$.length = 0 },
            addLast: (entry$: {value$: unknown}) => listValues$.push(entry$.value$),
        }}]},
    }
    Reflect.apply(md_dynamic_view.prototype.set_parameter$, view$, ["docs", [[0, docRef$.ref_guid_$]]])
    check$(listValues$.length === 1 && listValues$[0] === docRef$, "A list parameter decodes references in the owning configuration")
    const presentations$ = new Map<string, ReturnType<typeof md_persistent.getRef$>>([[docRef$.ref_guid_$, docRef$], [objectRef$.ref_guid_$, objectRef$]] as const)
    for (const type$ of [sys_any_document_ref, sys_any_ref, mixed]) {
        const cell$ = materializeServerRoleValue$(attr_ref_union, type$, docRef$.ref_guid_$, presentations$, "list cell", config)
        check$(cell$ === docRef$, type$.name + " displays a bare UUID in a Dynamic View cell")
    }
    let wrongCell$ = false
    try { materializeServerRoleValue$(attr_scalar_ref_union, scalar, [0, objectRef$.ref_guid_$], presentations$, "list cell", config) }
    catch (error$) { wrongCell$ = error$ instanceof Error && error$.message.includes("outside its declared union") }
    check$(wrongCell$, "A cached presentation cannot override the declared reference family")
    const nativeFetch$ = window.fetch
    try {
        for (const [pure$, tagged$, valid$] of [[docRef$, docRef$, true], [objectRef$, docRef$, false],
            [docRef$, objectRef$, false]] as const) {
            window.fetch = async () => new Response(JSON.stringify({ok: 1,
                "1": {"-1": objectRef$.ref_guid_$, "-16": 1, "1": pure$.ref_guid_$, "2": [0, tagged$.ref_guid_$]}, "2": []}),
                {headers: {"content-type": "application/json"}})
            let loaded$: md_persistent | undefined
            try { loaded$ = await persistentReferenceGetObject$.call(objectRef$) }
            catch (error$) {
                if (valid$ || !(error$ instanceof Error) || !error$.message.includes("type suffix")) throw error$
            }
            check$(valid$ ? loaded$ instanceof catalog && Object.is(loaded$.document$, docRef$) &&
                Object.is(loaded$.variant$, docRef$) : loaded$ === undefined,
                "Object reads validate bare and tagged family references against the object's configuration")
        }
    } finally { window.fetch = nativeFetch$ }
    return passed$
}
