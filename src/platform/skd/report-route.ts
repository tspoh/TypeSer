import {keyNames$} from "src/platform/core/key-names"
import {md_template, type Md_report} from "src/platform/metadata/metadata"
import type {SkdComposeOptions$} from "./output-processor"
import type {TemplateJson} from "src/platform/spreadsheet/schema"

export function skdReportCode$(reportClass$: Md_report): string {
    return __IS_DEV__ ? reportClass$.name$ : String(reportClass$.code$)
}

export function collectReportTemplates$(reportClass$: Md_report | undefined) {
    const out: NonNullable<SkdComposeOptions$["templates"]> = {}
    if (!reportClass$) return out
    const templates$ = new Set([...Object.values(reportClass$.children ?? {}), ...Object.values(Object.hasOwn(reportClass$, keyNames$.templates_$) ? reportClass$.templates_$ : {})])
    for (const template$ of templates$) {
        if (!(template$.prototype instanceof md_template)) continue
        const parsed = (template$ as typeof md_template).source$()
        if (!parsed || typeof parsed !== "object") throw new Error(`Invalid report template #${template$.code$}`)
        out[template$.code$] = parsed as TemplateJson
    }
    return out
}
