import type {MdModelClassSpec, SpecFields, SpecStaticValues} from "src/platform/types/types"
import {attr_memory, attr_scalar, attr_scalar_list, md_metadata, md_form, md_memory_object, md_persistent, md_blob, registerType, sys_string} from "src/platform/metadata/metadata"
import type {attr_list_wrapper} from "src/platform/metadata/tree-wrappers"
import {initMetadata} from "src/platform/metadata/metadata-init"
import {gAllOpenForms} from "src/platform/runtime/globals"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {BlobValue$} from "src/platform/runtime/impl-blob"
import {refTarget$} from "src/platform/runtime/impl-ref"

/** Real materialization, setters, submit, codecs and canonical hydration; transport only is local. */
export async function checkPersistentWriteRace$(): Promise<string[]> {
    const passed$: string[] = []
    const assert$ = (condition$: unknown, name$: string) => {
        if (!condition$) throw new Error(`${name$}; passed ${passed$.length} write-race checks`)
        passed$.push(name$)
    }
    class nested$ extends md_memory_object {
        declare text$: string
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63551} satisfies SpecStaticValues<typeof nested$>), instanceFields$: () => ({text$: {role: attr_scalar, type: sys_string, code$: 1}} satisfies SpecFields<typeof nested$>)} satisfies MdModelClassSpec<typeof nested$>)
    }
    class base$ extends md_persistent {
        declare text$: string
        declare normalized$: string
        declare binary$: BlobValue$
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63554} satisfies SpecStaticValues<typeof base$>), instanceFields$: () => ({text$: {role: attr_scalar, type: sys_string, code$: 1}, normalized$: {role: attr_scalar, type: sys_string, code$: 2}, binary$: {role: attr_scalar, type: md_blob, code$: 5}} satisfies SpecFields<typeof base$>)} satisfies MdModelClassSpec<typeof base$>)
    }
    class candidate$ extends base$ {
        declare nested$: nested$
        declare values$: attr_list_wrapper<typeof sys_string>
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63552} satisfies SpecStaticValues<typeof candidate$>), instanceFields$: () => ({nested$: {role: attr_memory, type: nested$, code$: 3}, values$: {role: attr_scalar_list, type: sys_string, code$: 4}} satisfies SpecFields<typeof candidate$>)} satisfies MdModelClassSpec<typeof candidate$>)
    }
    class editor$ extends md_form {
        static readonly render_form_$ = () => null
        static spec_$ = registerType(this, {staticFieldValues$: () => ({code$: 63553} satisfies SpecStaticValues<typeof editor$>)} satisfies MdModelClassSpec<typeof editor$>)
    }
    class fixture$ extends md_metadata {
        static spec_$ = registerType(this, {children$: () => [nested$, base$, candidate$, editor$], staticFieldValues$: () => ({code$: 63550} satisfies SpecStaticValues<typeof fixture$>)} satisfies MdModelClassSpec<typeof fixture$>)
    }
    initMetadata(fixture$)
    const nativeFetch$ = window.fetch
    let transport$: {sent$?: Record<string, unknown>, blobs$?: {field_id: number, clear: boolean}[], release$?: (response$: Response) => void, started$?: () => void} = {}
    window.fetch = async (url$, options$) => {
        if (!String(url$).includes("/api/runtime/save_obj")) throw new Error(`Unexpected write-race transport: ${url$}`)
        const body$ = options$?.body
        const request$ = JSON.parse(body$ instanceof FormData ? String(body$.get("request")) : String(body$))
        transport$.sent$ = request$["2"]
        transport$.blobs$ = body$ instanceof FormData ? JSON.parse(String(body$.get("blobs"))) : []
        return new Promise(resolve$ => {transport$.release$ = resolve$; transport$.started$?.()})
    }
    try {
        let sequence$ = 0
        for (const close$ of [false, true]) for (const scenario$ of ["scalar", "nested", "list", "blob-replace", "blob-clear", "blob-binding", "normal"]) {
            const object$ = candidate$.adjust_value$({text$: "Sent", normalized$: "Raw", nested$: {text$: "Before"}, values$: ["Before"]})
            const ref$ = candidate$.getRef$(++sequence$)
            object$.binary$ = object$.binary$.replace$(new Blob(["Sent bytes"]))
            const form$ = new RuntimeForm(editor$, {main$: object$, before_accept$: async () => {
                try {return await object$.write_$()}
                catch (error$) {console.error("Write-race fixture operation failed", error$); throw error$}
            }})
            gAllOpenForms.add(form$)
            try {
                form$.modified$ = true
                transport$ = {}
                const started$ = new Promise<void>(resolve$ => {transport$.started$ = resolve$})
                const saving$ = close$ ? form$.accept_$() : form$.save_$()
                // Wait for the actual acceptance/transport path, without a timing assumption.
                await Promise.race([started$, saving$.then(() => {throw new Error("Acceptance completed before transport")})])
                if (!transport$.release$) throw new Error("Write transport has no response continuation")
                assert$(transport$.sent$?.["1"] === "Sent" && transport$.sent$?.["-1"] === undefined, `${scenario$}/${close$}: sent candidate is a new object`)
                const originalBlob$ = object$.binary$
                switch (scenario$) {
                    case "scalar": object$.text$ = "Newer"; break
                    case "nested": object$.nested$.text$ = "Newer"; break
                    case "list": object$.values$.addLast({value$: "Newer"}); break
                    case "blob-replace": object$.binary$ = originalBlob$.replace$(new Blob(["Newer bytes"])); break
                    case "blob-clear": object$.binary$ = originalBlob$.clear$(); break
                    case "blob-binding": object$.binary$ = originalBlob$.bind$(ref$.ref_guid_$, 5, undefined); break
                }
                const changed$ = scenario$ !== "normal" && scenario$ !== "blob-binding"
                if (changed$) form$.modified$ = true
                const pending$ = object$.binary$.pending_data$
                transport$.release$(new Response(JSON.stringify({ok: 1, "1": {"-1": ref$.ref_guid_$, "-16": 1, "1": "Sent", "2": "Normalized", "3": {"1": "Server nested"}, "4": ["Before"], "5": 1}, "2": []}), {headers: {"Content-Type": "application/json"}}))
                assert$(await saving$ === !changed$ && form$.modified$ === changed$, `${scenario$}/${close$}: dirty revision and acceptance agree`)
                assert$(Object.is(object$.ref$, ref$) && object$.version$ === 1 && object$.normalized$ === "Normalized", `${scenario$}/${close$}: identity/version and untouched normalization are admitted`)
                assert$(object$.text$ === (scenario$ === "scalar" ? "Newer" : "Sent") && object$.nested$.text$ === (scenario$ === "nested" ? "Newer" : "Server nested"), `${scenario$}/${close$}: newer scalar/embedded values survive`)
                assert$(object$.values$.length === (scenario$ === "list" ? 2 : 1) && refTarget$(ref$).values$.length === 1 && refTarget$(ref$).text$ === "Sent", `${scenario$}/${close$}: edited list and committed canonical target stay separate`)
                assert$(object$.binary$.version$ === 1 && object$.binary$.pending_data$ === (scenario$ === "blob-replace" ? pending$ : scenario$ === "blob-clear" ? null : undefined), `${scenario$}/${close$}: Blob selection/clear rebased; binding alone is unchanged`)
                assert$(!close$ || !changed$ || gAllOpenForms.has(form$), `${scenario$}/${close$}: OK retains an editor with newer edits`)
                if (changed$) {
                    const blobChanged$ = object$.binary$.changed$
                    transport$ = {}
                    const nextStarted$ = new Promise<void>(resolve$ => {transport$.started$ = resolve$})
                    const nextSave$ = form$.save_$()
                    await Promise.race([nextStarted$, nextSave$.then(() => {throw new Error("Second acceptance completed before transport")})])
                    if (!transport$.release$) throw new Error("Second write has no response continuation")
                    assert$(transport$.sent$?.["-16"] === 1 && transport$.sent$?.["-1"] === ref$.ref_guid_$, `${scenario$}/${close$}: next request uses the committed identity/version`)
                    assert$(blobChanged$ ? transport$.blobs$?.[0]?.field_id === 5 && transport$.blobs$[0].clear === (scenario$ === "blob-clear") : transport$.blobs$?.length === 0, `${scenario$}/${close$}: next request includes only the pending Blob operation`)
                    transport$.release$(new Response(JSON.stringify({ok: 1, "1": {...transport$.sent$, "-16": 2, "5": blobChanged$ ? 2 : 1}, "2": []}), {headers: {"Content-Type": "application/json"}}))
                    assert$(await nextSave$ && !form$.modified$ && object$.version$ === 2, `${scenario$}/${close$}: retained changes can be saved normally`)
                    assert$(refTarget$(ref$).text$ === object$.text$ && object$.binary$.pending_data$ === undefined, `${scenario$}/${close$}: second commit admits the edited candidate and consumes pending bytes`)
                }
            } finally {
                gAllOpenForms.delete(form$)
            }
        }
        return passed$
    } finally {
        window.fetch = nativeFetch$
    }
}
