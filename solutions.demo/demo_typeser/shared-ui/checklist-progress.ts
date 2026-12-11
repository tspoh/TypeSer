import type {Md_form} from "src/platform/metadata/metadata"
import type {Row, Rows} from "src/platform/metadata/impl-tree"
import type {attr_tree_wrapper} from "src/platform/metadata/tree-wrappers"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import type {demo_feat_ui_step} from "../md"

export function observeChecklist$(form$: Pick<RuntimeForm<Md_form>, "use$" | "on_dispose_$">,
    steps$: () => attr_tree_wrapper<demo_feat_ui_step>, path$: attr_tree_wrapper<demo_feat_ui_step>,
    show$: (done$: number, total$: number) => void) {
    let stopWatchingFlags$: (() => void) | undefined
    const bindRows$ = () => {
        stopWatchingFlags$?.()
        const flags$: boolean[] = []
        function visit$(rows$: Rows<demo_feat_ui_step>, rowPath$: Row<demo_feat_ui_step>) {
            for (const row$ of rows$) {
                flags$.push(rowPath$.done$)
                if (row$.children.length) visit$(row$.children, rowPath$.children.firstRow!)
                rowPath$ = rowPath$.nextRow!
            }
        }
        visit$(steps$(), path$.firstRow!)
        const count$ = (...values$: boolean[]) => show$(values$.filter(Boolean).length, values$.length)
        if (flags$.length) stopWatchingFlags$ = form$.use$(...flags$)(count$)
        count$(...Array.from(steps$().iterate(true), row$ => row$.done$))
    }
    form$.use$(path$, path$.rVer)(bindRows$)
    form$.on_dispose_$(() => stopWatchingFlags$?.())
    bindRows$()
}
