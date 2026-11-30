import {createElement, useMemo, useRef, useState, type ReactNode} from "react"
import type {app_manager} from "src/platform/runtime/app-manager"
import type {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {Link$} from "src/platform/ui/common/Link"
import {parseMarkdown, type MarkdownNode} from "src/platform/ui/field/markdown-document"
import styles from "src/platform/ui/field/markdown.module.css"

type Navigate = app_manager["navigate_$"]

function CodeBlock({language, code}: {language: string, code: string}) {
    const element = useRef<HTMLElement>(null)
    const [result, setResult] = useState<{text: string, label: string}>()
    async function copy() {
        try {
            await navigator.clipboard.writeText(code)
            setResult({text: code, label: "Copied"})
        } catch {
            const selection = window.getSelection()
            if (element.current && selection) {
                const range = document.createRange()
                range.selectNodeContents(element.current)
                selection.removeAllRanges()
                selection.addRange(range)
            }
            setResult({text: code, label: "Select and copy"})
        }
    }
    return <div className={styles.codeBlock}>
        <div className={styles.codeHeader}><span>{language || "Code"}</span>
            <button type="button" aria-live="polite" onClick={copy}>{result?.text === code ? result.label : "Copy code"}</button>
        </div>
        <pre><code ref={element}>{code}</code></pre>
    </div>
}

function renderNode(node: MarkdownNode, key: number, navigate: Navigate): ReactNode {
    if (typeof node === "string") return node
    if (node.tag === "pre") return <CodeBlock key={key} language={node.language || ""} code={node.children.join("")}/>
    if (node.tag === "hr") return <hr key={key}/>
    const children = node.children.map((child, i) => renderNode(child, i, navigate))
    if (node.tag === "a" && node.address) {
        const url = new URL(node.address, window.location.href)
        if (url.origin === window.location.origin && !node.address.startsWith("#")) {
            return <Link$ key={key} to$={url.pathname + url.search + url.hash} title={node.title} onNavigate$={navigate}>{children}</Link$>
        }
        return <a key={key} href={node.address} title={node.title} rel="noreferrer">{children}</a>
    }
    if (node.tag === "table") return <div key={key} className={styles.tableScroll}><table>{children}</table></div>
    return createElement(node.tag, {key, start: node.start, style: node.align && {textAlign: node.align}}, children)
}

export function MarkdownText({text, form$}: {text: string, form$: RuntimeForm<any>}) {
    const manager = form$.layout_states_$.manager$ as (RuntimeForm<any> & Pick<app_manager, "navigate_$">) | undefined
    const navigate = manager?.navigate_$
    const content = useMemo(() => parseMarkdown(text).map((node, i) => renderNode(node, i, navigate)), [text, navigate])
    return <div className={styles.markdown}>{content}</div>
}
