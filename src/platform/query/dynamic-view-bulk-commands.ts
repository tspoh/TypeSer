import {attr_standard, type Md_persistent, type md_persistent} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import {allowsAction$, requireAction$, showStandardCommand$, TypeCapability} from "src/platform/runtime/live-capabilities"
import {changeObjectStatus$, objectMarked$, objectPosted$, postingField$} from "src/platform/runtime/persistent-standard-commands"
import {requireFilledForPosting$} from "src/platform/runtime/required-fields"
import {confirmObjectAction$, standardObjectCommand$, withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {TableCommandOption$} from "src/platform/ui/model/ui-items"
import {keyNames$} from "src/platform/core/key-names"

export function bulkObjectCommands$(form$: RuntimeForm<any>, type$: Md_persistent, refs$: readonly Ref<md_persistent>[], listWritable$: () => boolean,
    runOperation$: (operation$: () => Promise<void>) => Promise<void>, completed$: (refs$: readonly Ref<md_persistent>[]) => void): TableCommandOption$[] {
    const writable$ = () => listWritable$() && !form$.Form$.read_only$ && !form$.parameters$.read_only$ && !form$.capability_read_only_$?.() && !form$.lifetime_signal_$.aborted
    if (!writable$()) return []
    const result$: TableCommandOption$[] = []
    function offer$(key$: string, title$: string, mask$: TypeCapability, operation$: "post" | "unpost" | "mark" | "unmark" | "delete") {
        const required$ = {type$: type$.code$, mask$: mask$, standard$: true, refs$: refs$.map(ref$ => ref$.ref_guid_$)}
        if (!allowsAction$(form$, required$) && !showStandardCommand$(form$, required$)) return
        const run$ = () => withObjectCommandErrors$(form$, async () => {
            if (!refs$.length || !writable$() || !allowsAction$(form$, required$)) return
            if (!await confirmObjectAction$(form$, title$ + " — " + refs$.length + " selected?", title$)) return
            const done$: Ref<md_persistent>[] = []
            try {
                await runOperation$(async () => {
                    for (const ref$ of refs$) {
                        if (!writable$() || !allowsAction$(form$, required$)) throw new Error("This command is no longer available.")
                        const object$ = await ref$.get_object_$()
                        if (!object$) throw new Error("This record is no longer available.")
                        if (!writable$()) throw new Error("This command is no longer available.")
                        requireAction$(form$, {...required$, object$})
                        if (operation$ === "delete") {
                            if (Reflect.get(object$, keyNames$.predefined_name$)) throw new Error("Predefined records cannot be deleted.")
                            await object$.delete_$()
                        } else {
                            const alreadySet$ = operation$ === "mark" ? objectMarked$(object$) : operation$ === "unmark" ? !objectMarked$(object$) :
                                operation$ === "post" ? objectPosted$(object$) : !objectPosted$(object$)
                            if (!alreadySet$) {
                                if (operation$ === "post") requireFilledForPosting$(object$)
                                const restore$ = changeObjectStatus$(object$, operation$)
                                try { await object$.write_$() } catch (error$) { restore$(); throw error$ }
                            }
                        }
                        done$.push(ref$)
                    }
                })
            } catch (error$) {
                throw new Error(`${done$.length} of ${refs$.length} processed. ${error$ instanceof Error ? error$.message : String(error$)}`)
            } finally { completed$(done$) }
        }, title$)
        const command$ = standardObjectCommand$(title$, allowsAction$(form$, required$) ? run$ : undefined)
        command$.required_capability$ = required$
        result$.push({key$, command$})
    }
    if (postingField$(type$)) {
        offer$("post", "Post", TypeCapability.post, "post")
        offer$("unpost", "Cancel posting", TypeCapability.unpost, "unpost")
    }
    if (type$.fields_$.is_deleted$ instanceof attr_standard) {
        offer$("mark", "Mark for deletion", TypeCapability.mark, "mark")
        offer$("unmark", "Unmark for deletion", TypeCapability.mark, "unmark")
    }
    offer$("delete", "Delete permanently", TypeCapability.delete, "delete")
    return result$
}
