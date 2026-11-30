import type {RefObject} from "react"
import type {IconifyIcon} from "@iconify/types"
import bold from "@iconify-icons/mdi/format-bold"
import italic from "@iconify-icons/mdi/format-italic"
import strike from "@iconify-icons/mdi/format-strikethrough"
import heading from "@iconify-icons/mdi/format-header-2"
import bullets from "@iconify-icons/mdi/format-list-bulleted"
import numbers from "@iconify-icons/mdi/format-list-numbered"
import quote from "@iconify-icons/mdi/format-quote-close"
import code from "@iconify-icons/mdi/code-tags"
import table from "@iconify-icons/mdi/table"
import link from "@iconify-icons/mdi/link-variant"
import clear from "@iconify-icons/mdi/close"
import {CorpMenuLayout} from "src/platform/ui/common/CorpMenu"
import {CorpButton} from "src/platform/ui/common/CorpButton"
import {CorpSubMenu} from "src/platform/ui/common/CorpSubMenu"
import {useInCorpMenu$} from "src/platform/ui/common/useCorpSubMenu"
import {CorpButtonGroup} from "src/platform/ui/group/group-buttons/GroupButtons"
import {ui_enum_button_group_representation, ui_enum_button_representation} from "src/platform/ui/model/ui-enums"
import {tableActionAllowed, type TableAction} from "src/platform/ui/field/markdown-table"
import styles from "src/platform/ui/field/markdown.module.css"

type Commands = {
    host: RefObject<HTMLElement | null>
    pressed: string[]
    cell?: HTMLTableCellElement
    inLink: boolean
    literal: boolean
    editable: boolean
    source: boolean
    format: (command: string, block?: string) => void
    editTable: (action: TableAction) => void
    editLink: () => void
    removeLink: () => void
    clearValue?: () => void
    clearDisabled?: boolean
    clearRef?: RefObject<HTMLButtonElement | null>
    toggleSource: () => void
}

function ClearCommand({clearValue, clearDisabled, clearRef}: Pick<Commands, "clearValue" | "clearDisabled" | "clearRef">) {
    return <CorpButton label$="Clear" tooltip$="Clear" aria-label="Clear" picture$={clear}
        buttonRepresentation$={ui_enum_button_representation.picture$} elementRef$={clearRef}
        disabled={clearDisabled} onMouseDown={event => event.preventDefault()} onClick$={clearValue}/>
}

function Commands({host, pressed, cell, inLink, literal, editable, source, format, editTable, editLink, removeLink, clearValue, clearDisabled, toggleSource}: Commands) {
    const inMenu = useInCorpMenu$()
    const picture = ui_enum_button_representation.picture$
    const compact = ui_enum_button_group_representation.compact$
    function mark(label: string, icon: IconifyIcon, command: string, block?: string) {
        const active = pressed.includes(block ?? command)
        return <CorpButton label$={label} aria-label={label} tooltip$={label} picture$={icon} buttonRepresentation$={picture}
            checked$={inMenu ? active : undefined} aria-pressed={inMenu ? undefined : active}
            onMouseDown={event => event.preventDefault()} onClick$={() => format(command, block)}/>
    }
    function tableCommand(label: string, action: TableAction) {
        return <CorpButton label$={label} disabled={!tableActionAllowed(action, cell)} onClick$={() => editTable(action)}/>
    }
    return <>
        {editable && !source && <>
            <CorpButtonGroup representation$={compact}>
                {mark("Bold", bold, "bold")}{mark("Italic", italic, "italic")}{mark("Strikethrough", strike, "strikeThrough")}
            </CorpButtonGroup>
            <CorpSubMenu label$={inMenu ? "Table" : <span className={styles.submenuCaption}>Table</span>} tooltip$="Table" aria-label="Table" picture$={table}
                buttonRepresentation$={ui_enum_button_representation.picture_and_text$} portal_host$={host}>
                {tableCommand("Insert table", "insert")}
                <div role="separator"/>
                {tableCommand("Insert row above", "row-above")}{tableCommand("Insert row below", "row-below")}
                {tableCommand("Insert column left", "column-left")}{tableCommand("Insert column right", "column-right")}
                <div role="separator"/>
                {tableCommand("Delete row", "delete-row")}{tableCommand("Delete column", "delete-column")}{tableCommand("Delete table", "delete-table")}
            </CorpSubMenu>
            <CorpSubMenu label$={inMenu ? "Link" : <span className={styles.submenuCaption}>Link</span>} tooltip$="Link" aria-label="Link" picture$={link}
                buttonRepresentation$={ui_enum_button_representation.picture_and_text$} portal_host$={host}>
                <CorpButton label$={inLink ? "Edit link" : "Insert link"} disabled={literal} onClick$={editLink}/>
                <CorpButton label$="Remove link" disabled={!inLink} onClick$={removeLink}/>
            </CorpSubMenu>
            <CorpButtonGroup representation$={compact}>
                {mark("Heading", heading, "formatBlock", "h2")}
                {mark("Bulleted list", bullets, "insertUnorderedList")}{mark("Numbered list", numbers, "insertOrderedList")}
                {mark("Quote", quote, "formatBlock", "blockquote")}{mark("Code block", code, "formatBlock", "pre")}
            </CorpButtonGroup>
        </>}
        {inMenu && clearValue && <ClearCommand clearValue={clearValue} clearDisabled={clearDisabled}/>}
        {editable && <CorpButton showInAllActionOnly$ label$={source ? "Visual editor" : "Edit Markdown source"} onClick$={toggleSource}/>}
    </>
}

export function MarkdownCommandBar(props: Commands) {
    return <CorpMenuLayout has_extra_actions_$={() => props.editable} items$={[]} aria_label$="Text formatting" content_role$="group"
        toolbar_children$={props.clearValue && <CorpButtonGroup representation$={ui_enum_button_group_representation.compact$}>
            <ClearCommand clearValue={props.clearValue} clearDisabled={props.clearDisabled} clearRef={props.clearRef}/>
        </CorpButtonGroup>}
        class_name$={styles.commandBar} portal_host$={props.host}><Commands {...props}/></CorpMenuLayout>
}
