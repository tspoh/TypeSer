/**
 * Lazy Recursive SKD Available-Fields Tree Picker (Wave 2, Owner Invariant #5).
 *
 * - Root fields come from the sanitized report plan (`fields`).
 * - ONLY unambiguous single-target reference fields (`expandable === true && !isUnion && !isEmbedded`)
 *   render an expand toggle (`▶` / `▼`) and lazily load child attributes via `client$.fieldsExpand`.
 * - Union fields (`md_union` / `attr_ref_union` / `attr_scalar_ref_union`) NEVER show an expand
 *   toggle and can never be traversed.
 * - Every expanded child registers its full numeric `pathIds` (`[logicalId, attrId1, ...]`)
 *   with the parent settings form so ID-only persistence works across reloads without string names.
 */
import {useState, type ReactNode} from "react"
import {RegisteredMenuButton$} from "src/platform/ui/common/useCorpSubMenu"
import styles from "src/platform/ui/common/buttons.module.css"
import type {SkdReportClient$} from "./client"
import type {SkdFieldDescriptor$} from "./types"

export function isFieldExpandable$(field: SkdFieldDescriptor$): boolean {
    if (field.isUnion === true || field.isEmbedded === true) return false
    if (field.valueRole === "attr_ref_union" || field.valueRole === "attr_scalar_ref_union" || field.valueRole === "attr_memory") {
        return false
    }
    return field.expandable === true
}

export function fieldPathIdsKey$(field: SkdFieldDescriptor$, fallbackIdx?: number): string {
    if (Array.isArray(field.pathIds) && field.pathIds.length > 0) return field.pathIds.join(".")
    const lid = Number.isSafeInteger(field.logicalId) && field.logicalId > 0 ? field.logicalId : (fallbackIdx ?? 0) + 1
    return String(lid)
}

export function SkdFieldTreePicker({
    client,
    reportCode,
    rootFields,
    selectedPaths,
    mode = "multi",
    onTogglePath,
    onPickField,
    onRegisterFields,
    filterPredicate,
}: {
    client: SkdReportClient$
    reportCode: string
    rootFields: readonly SkdFieldDescriptor$[]
    selectedPaths?: readonly string[]
    mode?: "multi" | "pick" | "menu"
    onTogglePath?: (field: SkdFieldDescriptor$, checked: boolean) => void
    onPickField?: (field: SkdFieldDescriptor$) => void
    onRegisterFields?: (fields: readonly SkdFieldDescriptor$[]) => void
    filterPredicate?: (field: SkdFieldDescriptor$) => boolean
}): ReactNode {
    const [expanded, setExpanded] = useState<Record<string, boolean>>({})
    const [childrenByKey, setChildrenByKey] = useState<Record<string, readonly SkdFieldDescriptor$[]>>({})
    const [loadingByKey, setLoadingByKey] = useState<Record<string, boolean>>({})
    const [errorByKey, setErrorByKey] = useState<Record<string, string>>({})

    const visibleRoots = rootFields.filter(f => !f.isHiddenKey && !f.dataPath.includes(".") && (!filterPredicate || filterPredicate(f)))

    const toggleExpand = async (field: SkdFieldDescriptor$, idx: number) => {
        if (!isFieldExpandable$(field)) return
        const key = fieldPathIdsKey$(field, idx)
        if (expanded[key]) {
            setExpanded(prev => ({...prev, [key]: false}))
            return
        }
        setExpanded(prev => ({...prev, [key]: true}))
        if (childrenByKey[key]) return
        const pathIds = Array.isArray(field.pathIds) && field.pathIds.length > 0
            ? field.pathIds
            : [Number.isSafeInteger(field.logicalId) && field.logicalId > 0 ? field.logicalId : idx + 1]
        setLoadingByKey(prev => ({...prev, [key]: true}))
        setErrorByKey(prev => {
            const next = {...prev}
            delete next[key]
            return next
        })
        try {
            const res = await client.fieldsExpand(reportCode, pathIds)
            const kids = Array.isArray(res.children) ? res.children : []
            setChildrenByKey(prev => ({...prev, [key]: kids}))
            if (kids.length > 0) onRegisterFields?.(kids)
        } catch (err) {
            setErrorByKey(prev => ({...prev, [key]: err instanceof Error ? err.message : String(err)}))
        } finally {
            setLoadingByKey(prev => ({...prev, [key]: false}))
        }
    }

    const renderNode = (field: SkdFieldDescriptor$, idx: number, depth: number): ReactNode => {
        const key = fieldPathIdsKey$(field, idx)
        const canExpand = isFieldExpandable$(field)
        const isOpen = Boolean(expanded[key])
        const isLoading = Boolean(loadingByKey[key])
        const errText = errorByKey[key]
        const kids = (childrenByKey[key] ?? []).filter(k => !filterPredicate || filterPredicate(k))
        const isSelected = Boolean(selectedPaths?.includes(field.dataPath))
        const displayLabel = depth === 0 ? field.title : (field.shortTitle || field.title)

        if (mode === "menu") {
            return <div key={field.dataPath} role="none" data-field-path={field.dataPath}>
                <div className={styles.fieldMenuRow} role="none" style={{paddingInlineStart: `${depth * 1.1}rem`}}>
                    <RegisteredMenuButton$ type="button" role="menuitem" data-testid={`skd-pick-${field.dataPath}`}
                        disabled={field.restrictions?.group === false} onClick={() => onPickField?.(field)}>
                        {displayLabel}
                    </RegisteredMenuButton$>
                    {canExpand && <RegisteredMenuButton$ type="button" role="menuitem" aria-expanded={isOpen}
                        aria-label={`Expand ${field.title}`} data-testid={`skd-expand-${field.dataPath}`}
                        onClick={() => void toggleExpand(field, idx)}>{isOpen ? "▾" : "▸"}</RegisteredMenuButton$>}
                </div>
                {isOpen && isLoading && <div role="status">Loading attributes…</div>}
                {isOpen && errText && <div role="alert">{errText}</div>}
                {isOpen && !isLoading && kids.map((child, ci) => renderNode(child, ci, depth + 1))}
            </div>
        }
        return (
            <div key={field.dataPath} data-field-path={field.dataPath} data-is-union={field.isUnion ? "true" : "false"}>
                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.35rem",
                        paddingInlineStart: `${depth * 1.1}rem`,
                        marginBottom: "0.2rem",
                    }}
                >
                    {canExpand ? (
                        <button
                            type="button"
                            aria-label={`Expand ${field.title}`}
                            aria-expanded={isOpen}
                            data-testid={`skd-expand-${field.dataPath}`}
                            onClick={() => void toggleExpand(field, idx)}
                            style={{
                                width: "1.4rem",
                                padding: "0 0.2rem",
                                cursor: "pointer",
                                fontSize: "0.75em",
                            }}
                        >
                            {isOpen ? "▼" : "▶"}
                        </button>
                    ) : (
                        <span style={{display: "inline-block", width: "1.4rem"}}/>
                    )}
                    {mode === "multi" ? (
                        <label style={{display: "flex", alignItems: "center", gap: "0.3rem", cursor: "pointer"}}>
                            <input
                                type="checkbox"
                                aria-label={field.title}
                                checked={isSelected}
                                onChange={e => onTogglePath?.(field, e.currentTarget.checked)}
                            />
                            <span>{displayLabel}</span>
                        </label>
                    ) : (
                        <button
                            type="button"
                            data-testid={`skd-pick-${field.dataPath}`}
                            onClick={() => onPickField?.(field)}
                            style={{
                                textAlign: "left",
                                cursor: "pointer",
                                background: isSelected ? "#e0f2fe" : "transparent",
                                border: "1px solid transparent",
                                borderRadius: "3px",
                                padding: "0.1rem 0.35rem",
                            }}
                        >
                            {displayLabel}
                        </button>
                    )}
                </div>
                {isOpen && isLoading && (
                    <div style={{paddingInlineStart: `${(depth + 1) * 1.1 + 1.4}rem`, fontSize: "0.82em", color: "#64748b"}}>
                        Loading attributes…
                    </div>
                )}
                {isOpen && errText && (
                    <div role="alert" style={{paddingInlineStart: `${(depth + 1) * 1.1 + 1.4}rem`, fontSize: "0.82em", color: "#b91c1c"}}>
                        {errText}
                    </div>
                )}
                {isOpen && !isLoading && kids.map((child, ci) => renderNode(child, ci, depth + 1))}
            </div>
        )
    }

    return (
        <div data-testid="skd-field-tree" role={mode === "menu" ? "none" : "tree"} style={mode === "menu" ? undefined : {display: "grid", gap: "0.15rem"}}>
            {visibleRoots.map((f, i) => renderNode(f, i, 0))}
        </div>
    )
}
