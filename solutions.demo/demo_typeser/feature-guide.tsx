import type {Md_form} from "src/platform/metadata/metadata";
import type {RuntimeForm} from "src/platform/ui/form/runtime-form";
import {sys_ui_f_field_label, sys_ui_f_group_usual} from "src/platform/ui/model/ui-items";
import {ui_enum_usual_group_behavior, ui_enum_usual_group_representation} from "src/platform/ui/model/ui-enums";
import type excerpts from "./feature-excerpts.json";
import styles from "./feature-list.module.css";

type Guide$ = {
    source$: string; proves$: string; steps$: readonly string[]; excerpt$: keyof typeof excerpts; contract$: string
    title$?: string; collapsed$?: boolean
}

let pendingExcerpts: Promise<typeof excerpts> | undefined

function loadExcerpts() {
    return pendingExcerpts ??= fetch(new URL("./feature-excerpts.json", import.meta.url)).then(response => {
        if (!response.ok) throw new Error("Source excerpts are unavailable.")
        return response.json() as Promise<typeof excerpts>
    }).catch(error => {
        pendingExcerpts = undefined
        throw error
    })
}

/** One source-backed exercise per showcase. The surrounding controls remain usable while it is collapsed. */
export function featureGuide$(form$: Pick<RuntimeForm<Md_form>, "createMaterializedItems_$" | "use$" | "lifetime_signal_$">, guide$: Guide$) {
    const {ReuseGuide$} = form$.createMaterializedItems_$(sys_ui_f_field_label)
    const {GuideGroup$} = form$.createMaterializedItems_$(sys_ui_f_group_usual)
    const fence$ = "```"
    const markdown$ = (snippet$: string) => [
        "### What it proves", guide$.proves$,
        "### Try it in 15 seconds", guide$.steps$.map((step$, i$) => (i$ + 1) + ". " + step$).join("\n"),
        "### Under the hood", "Source file in the demo template · `" + guide$.source$ + "`",
        fence$ + (guide$.source$.endsWith(".sql") ? "sql" : "tsx") + "\n" + snippet$ + "\n" + fence$,
        "### PostgreSQL & runtime contract", guide$.contract$,
    ].join("\n\n")
    GuideGroup$.collapsed$ = guide$.collapsed$ ?? true
    let loaded$ = false
    ReuseGuide$.title$ = markdown$("Loading source excerpt…")
    const expand$ = async () => {
        if (GuideGroup$.collapsed$ || loaded$) return
        try {
            const snippets$ = await loadExcerpts()
            if (form$.lifetime_signal_$.aborted) return
            ReuseGuide$.title$ = markdown$(snippets$[guide$.excerpt$].join("\n"))
            loaded$ = true
        } catch {
            if (!form$.lifetime_signal_$.aborted) ReuseGuide$.title$ = markdown$("Close and reopen this guide to retry loading the excerpt.")
        }
    }
    form$.use$(GuideGroup$.path$.collapsed$)(expand$)
    if (!GuideGroup$.collapsed$) void expand$()
    return <GuideGroup$ title$={guide$.title$ ?? "Guide & source"} behavior$={ui_enum_usual_group_behavior.collapsible$}
        representation$={ui_enum_usual_group_representation.normal_separation$} horizontal_stretch$>
        <ReuseGuide$ markdown$ class_name$={styles.reuseGuide}/>
    </GuideGroup$>
}
