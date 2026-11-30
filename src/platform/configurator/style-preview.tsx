import {cellStyleDeclarations} from "src/platform/styles/cell-style"
import {useEffect, useState} from "react"
import styles from "./root-layout.module.css"

export function StylePreview({cssText, onChange, onCommit}: {cssText: string; onChange: (value: string) => void; onCommit: () => void}) {
    const [draft, setDraft] = useState(cssText)
    useEffect(() => setDraft(cssText), [cssText])
    let safe = "", error = ""
    try {safe = cellStyleDeclarations(draft)} catch (reason) {error = String(reason)}
    return <div className={styles.styleEditor}><label>CSS declarations
        <textarea rows={3} spellCheck={false} value={draft} onChange={event => {
            const text = event.currentTarget.value
            setDraft(text)
            onChange(text)
        }} onBlur={onCommit}/>
    </label>{error && <span role="alert">{error}</span>}<table className={styles.stylePreview} aria-label="Style preview"><tbody>
        {["", "Light", "Dark", "", ""].map((scheme, index) =>
            <tr key={index} style={scheme ? {colorScheme: scheme.toLowerCase()} : undefined}>
                <td>{scheme || "Sample"}</td>
                <td ref={cell => {if (cell) cell.style.cssText = scheme ? safe : ""}}>42.00</td>
                <td>Piece</td>
            </tr>)}
    </tbody></table></div>
}
