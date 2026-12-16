import {Icon} from "@iconify/react/offline"
import {
    buildSiteNavigationPreview$,
    type SiteNavigationPreviewNode$,
} from "./site-navigation-preview"
import type {Md_root, md_command_group, md_site, md_subsystem} from "src/platform/metadata/metadata"
import styles from "./root-layout.module.css"

function PreviewNodeList$({
    nodes$,
    onSelectTarget$,
}: {
    readonly nodes$: readonly SiteNavigationPreviewNode$[]
    readonly onSelectTarget$: (target$: Md_root | md_subsystem | md_command_group) => void
}) {
    if (!nodes$.length) return null
    return <ul className={styles.siteNavPreviewList}>
        {nodes$.map(node$ => <li key={node$.key$} className={styles.siteNavPreviewItem}>
            <div className={styles.siteNavPreviewRow}>
                {node$.target$
                    ? <button
                        type="button"
                        className={styles.siteNavPreviewLink}
                        data-kind={node$.kind$}
                        onClick={() => onSelectTarget$(node$.target$!)}
                    >
                        {node$.icon$ && <Icon aria-hidden="true" icon={node$.icon$}/>}
                        <span>{node$.title$}</span>
                        {node$.subtitle$ && <span className={styles.siteNavPreviewSubtitle}>{node$.subtitle$}</span>}
                    </button>
                    : <span className={styles.siteNavPreviewLabel}>{node$.title$}</span>}
                {node$.kind$ === "home" && <span className={styles.siteNavPreviewBadge}>Home</span>}
                {node$.missing_select_rls$ && <span
                    className={styles.siteNavPreviewRlsBadge}
                    title={`No permissive SELECT RLS policy found for ${node$.rls_target_name$ ?? node$.title$}`}
                >No SELECT RLS</span>}
            </div>
            {!!node$.children$.length && <PreviewNodeList$ nodes$={node$.children$} onSelectTarget$={onSelectTarget$}/>}
        </li>)}
    </ul>
}

export function SiteNavigationPreviewPanel({
    configuration$,
    site$,
    onSelectTarget$,
}: {
    readonly configuration$: Md_root
    readonly site$: md_site
    readonly onSelectTarget$: (target$: Md_root | md_subsystem | md_command_group) => void
}) {
    let preview$
    let error$ = ""
    try {
        preview$ = buildSiteNavigationPreview$(configuration$, site$)
    } catch (reason$) {
        error$ = reason$ instanceof Error ? reason$.message : String(reason$)
    }
    return <section className={styles.siteNavPreview} aria-label="Site navigation preview">
        <header className={styles.siteNavPreviewHeader}>
            <strong>Static navigation preview</strong>
            <span className={styles.siteNavPreviewHint}>
                Authoring-only metadata preview (runtime visibility still enforces PostgreSQL RLS)
            </span>
        </header>
        {error$
            ? <div role="alert">{error$}</div>
            : !preview$ || !preview$.nodes$.length
                ? <div className={styles.siteNavPreviewEmpty}>No navigation items assigned to this site.</div>
                : <>
                    {!preview$.home_form$ && <div className={styles.siteNavPreviewNotice}>
                        No Home form (`main_home_form$`) is assigned to this site.
                    </div>}
                    {preview$.missing_select_rls_count$ > 0 && <div className={styles.siteNavPreviewNotice}>
                        {preview$.missing_select_rls_count$} item(s) lack a permissive SELECT RLS policy and will be hidden at runtime.
                    </div>}
                    <PreviewNodeList$ nodes$={preview$.nodes$} onSelectTarget$={onSelectTarget$}/>
                </>}
    </section>
}
