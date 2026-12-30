import type {DetailMenuAnchor$} from "src/platform/spreadsheet/viewer"
import buttonStyles from "src/platform/ui/common/buttons.module.css"
import {CorpSubMenu} from "src/platform/ui/common/CorpSubMenu"
import {ContextMenuPopup$, RegisteredMenuButton$} from "src/platform/ui/common/useCorpSubMenu"
import type {SkdReportClient$} from "./client"
import {SkdFieldTreePicker, isFieldExpandable$} from "./field-tree-picker"
import type {SkdActionChoice$} from "./report-form"
import type {SkdFieldDescriptor$} from "./types"

export function ReportActionMenu({anchor, choices, fields, client, reportCode, canDrill, choose, dismiss}: {
    anchor: DetailMenuAnchor$
    choices: readonly SkdActionChoice$[]
    fields: readonly SkdFieldDescriptor$[]
    client: SkdReportClient$
    reportCode: string
    canDrill: boolean
    choose: (choice: SkdActionChoice$) => void
    dismiss: () => void
}) {
    const canBrowse = (field: SkdFieldDescriptor$) =>
        !field.isHiddenKey && (field.restrictions?.group !== false || isFieldExpandable$(field))
    const fieldActions = choices.filter(c => c.kind === "filter" || c.kind === "order_asc" ||
        c.kind === "order_desc" || c.kind === "group" || c.kind === "apply_appearance")
    const details = choices.filter(c => !fieldActions.includes(c))
    const showFields = canDrill && fields.some(f => !f.dataPath.includes(".") && canBrowse(f))
    const item = (choice: SkdActionChoice$) => {
        const label = choice.kind === "order_asc" ? "Sort ascending"
            : choice.kind === "order_desc" ? "Sort descending"
            : choice.kind === "group" ? "Group by this field"
            : choice.kind === "apply_appearance" ? "Highlight this field" : choice.label
        return <RegisteredMenuButton$ key={choice.id} type="button" role="menuitem"
            title={choice.label} onClick={() => choose(choice)}>
            <span className={`${buttonStyles.menuLabel} ${buttonStyles.contextLabel}`}>{label}</span>
        </RegisteredMenuButton$>
    }
    return <ContextMenuPopup$ {...anchor} close$={dismiss} dismissOnAnchor$ label$="Cell actions" testId$="skd-action-picker">
        {details.map(item)}
        {showFields && <CorpSubMenu type="button" data-testid="skd-drill-choose-field" label$="Drill down by field">
            <SkdFieldTreePicker client={client} reportCode={reportCode} rootFields={fields}
                mode="menu" filterPredicate={canBrowse} onPickField={field => choose({
                    id: `drill_group:${field.dataPath}`, label: `Drill down by ${field.title}`,
                    kind: "drill_group", drillField: field.dataPath,
                })}/>
        </CorpSubMenu>}
        {!!fieldActions.length && (!!details.length || showFields) && <div role="separator"/>}
        {fieldActions.map(item)}
    </ContextMenuPopup$>
}
