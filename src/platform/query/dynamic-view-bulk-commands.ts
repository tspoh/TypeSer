import {attr_standard, type Md_persistent, type md_persistent} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import {allowsAction$, requireAction$, showStandardCommand$, TypeCapability} from "src/platform/runtime/live-capabilities"
import {writeObjectStatus$, objectMarked$, objectPosted$, postingField$} from "src/platform/runtime/persistent-standard-commands"
import {requireFilledForPosting$} from "src/platform/runtime/required-fields"
import {confirmObjectAction$, standardObjectCommand$, withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {TableCommandOption$} from "src/platform/ui/model/ui-items"
import {keyNames$} from "src/platform/core/key-names"

type BulkProgress$ = {
    written$: readonly Ref<md_persistent>[]
    skipped$: readonly Ref<md_persistent>[]
    remaining$: readonly Ref<md_persistent>[]
}

export function bulkObjectCommands$(form$: RuntimeForm<any>, type$: Md_persistent, selection$: readonly Ref<md_persistent>[], listWritable$: () => boolean,
    runOperation$: (operation$: () => Promise<void>) => Promise<void>, completed$: (progress$: BulkProgress$) => void): TableCommandOption$[] {
    const writable$ = () => listWritable$() && !form$.Form$.read_only$ && !form$.parameters$.read_only$ && !form$.capability_read_only_$?.() && !form$.lifetime_signal_$.aborted
    if (!writable$()) return []
    const refs$ = [...new Map(selection$.map(ref$ => [ref$.ref_guid_$, ref$])).values()]
    const result$: TableCommandOption$[] = []
    function offer$(key$: string, title$: string, mask$: TypeCapability, operation$: "post" | "repost" | "unpost" | "mark" | "unmark" | "delete") {
        const required$ = {type$: type$.code$, mask$: mask$, standard$: true, refs$: refs$.map(ref$ => ref$.ref_guid_$)}
        if (!allowsAction$(form$, required$) && !showStandardCommand$(form$, required$)) return
        const run$ = () => withObjectCommandErrors$(form$, async () => {
            if (!refs$.length || !writable$() || !allowsAction$(form$, required$)) return
            if (!await confirmObjectAction$(form$, title$ + " — " + refs$.length + " selected?", title$)) return
            const written$: Ref<md_persistent>[] = []
            const skipped$: Ref<md_persistent>[] = []
            const processed$ = () => written$.length + skipped$.length
            const summary$ = () => `${written$.length} written, ${skipped$.length} skipped, ${refs$.length - processed$()} remaining.`
            let writing$ = false
            try {
                await runOperation$(async () => {
                    for (const ref$ of refs$) {
                        if (!writable$() || !allowsAction$(form$, required$)) throw new Error("This command is no longer available.")
                        const object$ = await ref$.get_object_$()
                        if (!object$) throw new Error("This record is no longer available.")
                        if (!writable$()) throw new Error("This command is no longer available.")
                        requireAction$(form$, {...required$, refs$: [ref$.ref_guid_$], object$})
                        if (operation$ === "delete") {
                            if (Reflect.get(object$, keyNames$.predefined_name$)) throw new Error("Predefined records cannot be deleted.")
                            writing$ = true
                            await object$.delete_$()
                        } else {
                            const skip$ = operation$ === "mark" ? objectMarked$(object$) : operation$ === "unmark" ? !objectMarked$(object$) :
                                operation$ === "post" ? objectPosted$(object$) : !objectPosted$(object$)
                            if (skip$) skipped$.push(ref$)
                            else {
                                const action$ = operation$ === "repost" ? "post" : operation$
                                if (action$ === "post") requireFilledForPosting$(object$)
                                writing$ = true
                                await writeObjectStatus$(object$, action$)
                            }
                        }
                        if (writing$) written$.push(ref$)
                        writing$ = false
                    }
                })
            } catch (error$) {
                const warning$ = writing$ ? " If the response was lost, check the current record before continuing." : ""
                throw new Error(`${processed$()} of ${refs$.length} processed. ${error$ instanceof Error ? error$.message : String(error$)} ${summary$()}${warning$}`)
            } finally {
                // Only unconfirmed references stay selected. Repost cannot infer progress from posted$.
                completed$({written$, skipped$, remaining$: refs$.slice(processed$())})
                if (skipped$.length) form$.show_operation_messages_$([
                    {level$: "info", text$: summary$()},
                    ...skipped$.map(ref$ => ({level$: "info" as const, text$: `Skipped ${ref$.ref_guid_$} (different state)`})),
                ])
            }
        }, title$)
        const command$ = standardObjectCommand$(title$, allowsAction$(form$, required$) ? run$ : undefined)
        command$.required_capability$ = required$
        result$.push({key$, command$})
    }
    if (postingField$(type$)) {
        offer$("post", "Post", TypeCapability.post, "post")
        offer$("repost", "Repost", TypeCapability.post, "repost")
        offer$("unpost", "Cancel posting", TypeCapability.unpost, "unpost")
    }
    if (type$.fields_$.is_deleted$ instanceof attr_standard) {
        offer$("mark", "Mark for deletion", TypeCapability.mark, "mark")
        offer$("unmark", "Unmark for deletion", TypeCapability.mark, "unmark")
    }
    offer$("delete", "Delete permanently", TypeCapability.delete, "delete")
    return result$
}
