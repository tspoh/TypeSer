import {fetchPost} from "src/platform/core/helpers"
import type {Md_template} from "src/platform/metadata/metadata"
import {formApplicationContext$} from "src/platform/runtime/application-context"
import {configurationRequestContext$} from "src/platform/runtime/configuration-version"
import {operationResponseError$} from "src/platform/runtime/operation-messages"
import {referenceManager$} from "src/platform/ui/form/reference-tools"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {sys_spreadsheet_document} from "./document"
import {readSpreadsheet} from "./compiler"

export async function resolveTemplate$(metadata: Md_template, form?: RuntimeForm<any>, variant = "default") {
    const context = configurationRequestContext$(form ? referenceManager$(form).parameters$.classes$[0] : metadata)

    async function request(action: "read" | "restore" | "save", source?: unknown) {
        const result = await fetchPost<{ok: number, data: {editable: boolean, source: unknown | null}}>(
            "runtime/print_template", {action, code: metadata.code$, variant, source}, context,
        )
        if (result.ok !== 1 || !result.data) throw operationResponseError$(result, "Could not access the print template")
        return result.data
    }

    // The site ships its base template. Stored overrides are available only to a signed-in audience.
    const audience = form && formApplicationContext$(form)?.init$
    const guest = audience?.email === "<undefined>" || audience?.real_email === "<undefined>"
    const saved = guest ? {source: null, editable: false} : await request("read")
    const original = metadata.source$()
    const source = saved.source ?? original
    return Object.assign(sys_spreadsheet_document.from_json_$(source), {
        key: String(metadata.code$) + "/" + variant,
        source,
        original,
        editable: saved.editable,
        async save(replacement: unknown | null) {
            if (!saved.editable) throw Error("Print template editing is unavailable")
            if (replacement === null) {
                await request("restore")
                return
            }
            if (readSpreadsheet(replacement).kind !== "template") throw Error("Expected a print template")
            await request("save", replacement)
        },
    })
}
