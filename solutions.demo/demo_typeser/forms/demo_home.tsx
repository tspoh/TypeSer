import {attr_memory, attr_scalar, md_form, type md_persistent, sys_bool} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_profit_loss_doc, demo_sku, demo_walkthrough_input, demo_walkthrough_result, trigger} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {Link$} from "src/platform/ui/common/Link";
import {sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_group_usual, sys_ui_form_command} from "typeser/ui-items";
import type {Ref} from "typeser/ref";
import {isEmptyRef$, refGuid$} from "typeser/ref";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {FormWarehousePerspectives} from "../shared-ui/warehouse-perspectives";
import {openApplicationSite$} from "src/platform/ui/form/application-site-command";
import {formatSignedUsd$, formatUsd$, formatWholeOrCentsUsd$, navigateAppRoute$} from "../shared-ui/commerce-format";
import {directDocumentRoute$} from "../shared-ui/report-helpers";
import styles from "../shared-ui/demo-home.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_home
export class demo_home extends md_form {
    declare walkthrough$: demo_walkthrough_result
    declare ready$: boolean
    declare failed$: boolean
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "home", sites$: [app_site.app$], main_home_form$: true, navigation_text$: "Warehouse & trading ERP, profit breakdown, developer examples, Warehouse Portal and MCP", code$: 204, description$: "Home"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({walkthrough$: {role: attr_memory, type: demo_walkthrough_result, code$: 1}, ready$: {role: attr_scalar, type: sys_bool, code$: 2}, failed$: {role: attr_scalar, type: sys_bool, code$: 3}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function shortWarehouseName$(name$: string): string {
    return name$.replace(/\s+warehouse$/i, "")
}

function HomeHero$({form$, report$, ready$, failed$, retry$, pending$}: {
    form$: FForm<Form>; report$: demo_walkthrough_result; ready$: boolean; failed$: boolean; retry$: () => void; pending$: () => Promise<void>
}) {
    const data$ = ready$ ? report$ : undefined
    const oatsGuid$ = refGuid$(demo_sku.oats$)
    const navigate$ = (route$: string) => { navigateAppRoute$(form$, route$) }

    const docLink$ = (
        label$: string,
        fallbackRoute$: string,
        pickRef$: (d$: demo_walkthrough_result) => Ref<md_persistent> | undefined,
    ) => {
        const ref$ = data$ ? pickRef$(data$) : undefined
        const route$ = directDocumentRoute$(ref$, fallbackRoute$) ?? fallbackRoute$
        return <Link$ inherit_query$={false}
            to$={route$}
            onNavigate$={async target$ => {
                if (ref$ && !isEmptyRef$(ref$)) {
                    navigate$(target$)
                    return
                }
                await pending$()
                const resolved$ = form$.ready$ ? form$.walkthrough$ : undefined
                if (form$.lifetime_signal_$.aborted) return
                const freshRef$ = resolved$ ? pickRef$(resolved$) : undefined
                navigate$(directDocumentRoute$(freshRef$, fallbackRoute$) ?? fallbackRoute$)
            }}
        >{label$}</Link$>
    }

    const reportLink$ = (label$: string, route$: string) => (
        <Link$ inherit_query$={false} to$={route$} onNavigate$={navigate$}>{label$}</Link$>
    )

    const pnlDocs$: demo_profit_loss_doc[] = data$ ? [...data$.pnl_docs$] : []
    const netLabel$ = data$ ? formatWholeOrCentsUsd$(data$.net_profit$) : ""

    return <div className={styles.hero}>
        <div className={styles.header}>
            <div className={styles.titleBlock}>
                <h1>Warehouse &amp; trading</h1>
                <strong>TypeSer feature showcase</strong>
                <p className={styles.subtitle}>January 2025 · Two warehouses · USD</p>
            </div>
            <a href="/" target="_blank" rel="noopener">About TypeSer</a>
        </div>

        <div className={styles.kpis} aria-label="January 2025 financial summary">
            <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Revenue</span>
                <span className={styles.kpiValue}>{data$ ? formatWholeOrCentsUsd$(data$.revenue$) : "…"}</span>
            </div>
            <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Gross profit</span>
                <span className={styles.kpiValue}>{data$ ? formatWholeOrCentsUsd$(data$.gross_profit$) : "…"}</span>
            </div>
            <div className={styles.kpi}>
                <span className={styles.kpiLabel}>Expenses</span>
                <span className={styles.kpiValue}>{data$ ? formatWholeOrCentsUsd$(data$.expenses$) : "…"}</span>
            </div>
            <div className={`${styles.kpi} ${styles.kpiHighlight}`}>
                <span className={styles.kpiLabel}>Net profit</span>
                <span className={styles.kpiValue}>{data$ ? formatWholeOrCentsUsd$(data$.net_profit$) : "…"}</span>
            </div>
        </div>

        <section className={styles.storyCard} aria-label="Balance sheet">
            <div className={styles.header}>
                <h2>{reportLink$("Balance Sheet", "/balance-sheet")}</h2>
                <span className={styles.subtitle}>January 31, 2025 · Accrual basis · USD</span>
            </div>
            {data$ && (data$.journal_count$ > 0 ? <div className={styles.balance}>
                <dl>
                    <dt>Cash</dt><dd>{formatUsd$(data$.gl_cash$)}</dd>
                    <dt>{reportLink$("Accounts receivable", "/ar-ap-activity")}</dt><dd>{formatUsd$(data$.gl_receivable$)}</dd>
                    <dt>{reportLink$("Merchandise inventory", "/inventory-activity")}</dt><dd>{formatUsd$(data$.gl_inventory$)}</dd>
                    <dt>Total assets</dt><dd>{formatUsd$(data$.gl_assets$)}</dd>
                </dl>
                <dl>
                    <dt>{reportLink$("Accounts payable", "/ar-ap-activity")}</dt><dd>{formatUsd$(data$.gl_payable$)}</dd>
                    <dt>Owner contributions</dt><dd>{formatUsd$(data$.gl_capital$)}</dd>
                    <dt>{reportLink$("Earnings to date", "/income-statement")}</dt><dd>{formatUsd$(data$.gl_earnings$)}</dd>
                    <dt>Total liabilities &amp; equity</dt><dd>{formatUsd$(data$.gl_claims$)}</dd>
                </dl>
            </div> : <p>No journal entries are visible as of January 31, 2025.</p>)}
            <div className={styles.storyFooter}>
                {reportLink$("Trial Balance", "/trial-balance")}
                <span>·</span>
                {reportLink$("General Ledger", "/general-ledger")}
                <span>·</span>
                {reportLink$(data$ && data$.journal_count$ > 0 ? `General Journal (${data$.journal_count$})` : "General Journal", "/general-journal")}
                <span>·</span>
                {reportLink$("Reconcile accounts", "/account-reconciliation")}
            </div>
            <p className={styles.subtitle}>Open the Balance Sheet, double-click an amount and choose <strong>View ledger entries</strong>. Double-click a transaction and choose <strong>Open value</strong> to see its source document.</p>
        </section>

        <section className={styles.storyCard} aria-label="Net profit breakdown">
            <h2>{data$ ? `Where did the ${netLabel$} come from?` : "Net profit by document"}</h2>
            <div className={styles.tableWrap}>
                <table className={styles.storyTable}>
                    <thead>
                        <tr>
                            <th>Document</th>
                            <th>Warehouse</th>
                            <th className={styles.effectCol}>Effect</th>
                        </tr>
                    </thead>
                    <tbody>
                        {pnlDocs$.length > 0 ? pnlDocs$.map((doc$, idx$) => {
                            const route$ = directDocumentRoute$(doc$.document$, "/profit-and-loss?period=2025-01") ?? "/profit-and-loss?period=2025-01"
                            const effect$ = Number(doc$.net_effect$ ?? 0)
                            const effectClass$ = effect$ > 0 ? styles.effectPositive : effect$ < 0 ? styles.effectNegative : ""
                            return <tr key={doc$.document$?.ref_guid_$ ?? idx$}>
                                <td><Link$ inherit_query$={false} to$={route$} onNavigate$={navigate$}>{doc$.kind_name$} {doc$.number$}</Link$></td>
                                <td>{shortWarehouseName$(doc$.warehouse_name$)}</td>
                                <td className={`${styles.effectCol} ${effectClass$}`}>{formatSignedUsd$(effect$, true)}</td>
                            </tr>
                        }) : <tr>
                            <td colSpan={3}>{failed$ ? <>Could not load the January report. <button type="button" onClick={retry$}>Retry</button></> : data$ ? "No documents for January 2025." : "Loading January 2025 documents…"}</td>
                        </tr>}
                    </tbody>
                </table>
            </div>
            <div className={styles.storyFooter}>
                {reportLink$("View profit and loss", "/profit-and-loss?period=2025-01")}
                <span>·</span>
                {reportLink$("Explore inventory", "/inventory-valuation?as_of=2025-01-31")}
                <span>·</span>
                {reportLink$("Purchase receipts", "/goods-receipts")}
            </div>
        </section>

        <details className={styles.history}>
            <summary>Follow the complete transaction history</summary>
            <div className={styles.historyBody}>
                {data$ && <p className={styles.historyTotals}>
                    January 2025 · Inventory <strong>{formatUsd$(data$.inventory_value$)}</strong> · Receivable <strong>{formatUsd$(data$.receivable$)}</strong> · Payable <strong>{formatUsd$(data$.payable$)}</strong> · Gross profit <strong>{formatUsd$(data$.gross_profit$)}</strong> · Net profit <strong>{formatUsd$(data$.net_profit$)}</strong>
                </p>}
                <ol className={styles.historyList}>
                    <li>Find the owner contribution in {reportLink$("General Journal", "/general-journal")}. It funds the bank account and increases equity.</li>
                    <li>
                        Open {docLink$("Purchase receipt NTH000001", "/goods-receipts", d$ => d$.receipt1$)} and check {reportLink$("Supplier balances", "/supplier-balances?period=2025-01")}.
                    </li>
                    <li>
                        Open {docLink$("Sales invoice SI-NTH000001", "/goods-expenses", d$ => d$.sale1$)} and {reportLink$("Sales and gross profit", "/sales-profit?period=2025-01")}.
                    </li>
                    <li>
                        Follow {docLink$("Transfer TBW000001", "/warehouse-transfers", d$ => d$.transfer1$)} and {docLink$("Audit AU-NTH000001", "/warehouse-audits", d$ => d$.audit1$)}, then check the minimum in {reportLink$("SKU stock (North)", `/sku-stock?warehouse=north&sku=oats&row=${oatsGuid$}`)}.
                    </li>
                    <li>
                        Inspect the moving average for South in {docLink$("Purchase receipt STH000001", "/goods-receipts", d$ => d$.receipt2$)} and {reportLink$("Inventory movements (South · Rolled oats)", "/inventory-movements?warehouse=south&sku=oats&period=2025-01")}.
                    </li>
                    <li>
                        Open {docLink$("Sales invoice SI-STH000001", "/goods-expenses", d$ => d$.sale2$)} and {docLink$("Stock write-off WO-STH000001", "/stock-write-offs", d$ => d$.writeoff1$)} in {reportLink$("Expenses by category", "/expenses-by-category?period=2025-01")}.
                    </li>
                    <li>
                        Review {docLink$("Supplier payment PAY000001", "/payments", d$ => d$.payment1$)} &amp; {docLink$("Customer payment PAY000002", "/payments", d$ => d$.payment2$)}, check {reportLink$("Customer balances", "/customer-balances?period=2025-01")} &amp; {reportLink$("Inventory valuation", "/inventory-valuation?as_of=2025-01-31")}, and trace net profit in {reportLink$("Profit and loss", "/profit-and-loss?period=2025-01")}.
                    </li>
                </ol>
            </div>
        </details>
    </div>
}

function FormJSX(form: FForm<Form>) {
    const {Form$, createMaterializedItems_$, createItems_$} = form;
    const {Welcome$, Warehouse$, Features$, SitesGuide$, Local$, Philosophy$} = createMaterializedItems_$(sys_ui_f_field_label);
    const {Sections$, Sites$, LocalSection$} = createMaterializedItems_$(sys_ui_f_group_usual);
    const {LocalSetup$, FullPhilosophy$} = createMaterializedItems_$(Decoration);
    const {OpenIntegration$} = createMaterializedItems_$(sys_ui_f_button);
    const {Hero$} = createItems_$(HomeHero$);
    let revision$ = 0
    const load$ = async () => {
        const id$ = ++revision$
        form.ready$ = form.failed$ = false
        const current$ = () => !form.lifetime_signal_$.aborted && id$ === revision$
        try {
            const reply$ = await callCustomTrigger$(trigger.demo_walkthrough_links$, demo_walkthrough_input.adjust_value$({anchor$: "jan-2025"}))
            if (!current$()) return
            if (reply$.ok) {
                form.walkthrough$ = reply$.data
                form.ready$ = true
            } else form.failed$ = true
        } catch {
            if (current$()) form.failed$ = true
        }
    }
    let pending$ = load$()

    const {Perspectives$} = createItems_$(FormWarehousePerspectives);

    return <Form$ title$="Warehouse & trading" auto_title$={false} class_name$={styles.home}>
        <Welcome$ visible$={false} title$="Warehouse & trading"/>
        <Hero$ form$={form} report$={form.path_$.walkthrough$} ready$={form.path_$.ready$} failed$={form.path_$.failed$} retry$={() => { pending$ = load$() }} pending$={() => pending$}/>
        <Sections$ class_name$={styles.sections}>
            <Warehouse$ class_name$={styles.section} markdown$ title$={[
                "## ERP sections",
                "- **Documents:** [Purchase receipts](/goods-receipts) · [Sales invoices](/goods-expenses) · [Stock transfers](/warehouse-transfers) · [Stock write-offs](/stock-write-offs) · [Warehouse audits](/warehouse-audits) · [Minimum stock levels](/minimum-stock-levels) · [Payments](/payments)",
                "- **Warehouse reports:** [SKU stock](/sku-stock) · [Inventory valuation](/inventory-valuation) · [Inventory movements](/inventory-movements)",
                "- **Catalogs:** [Warehouses](/warehouses) · [Items (SKUs)](/items) · [Suppliers](/suppliers) · [Customers](/customers) · [Expense categories](/expense-categories)",
                "- **Finance:** [Sales and gross profit](/sales-profit) · [Customer balances](/customer-balances) · [Supplier balances](/supplier-balances) · [Expenses by category](/expenses-by-category) · [Profit and loss](/profit-and-loss)",
                "- **Accounting:** [Chart of Accounts](/chart-of-accounts) · [General Journal](/general-journal) · [General Ledger](/general-ledger) · [Trial Balance](/trial-balance) · [Balance Sheet](/balance-sheet) · [Income Statement](/income-statement)",
                "- **Register reports:** [Inventory Activity](/inventory-activity) · [Sales Margin](/sales-margin) · [Inventory Expenses](/inventory-expenses) · [Receivables and Payables](/ar-ap-activity) · [Account Reconciliation](/account-reconciliation)",
            ].join("\n")}/>
            <Features$ class_name$={styles.section} markdown$ title$={[
                "## Interactive platform examples",
                "Try [Unions, choices & inline tables](/feature-lists) first. Open **Checklist** and add a step. You can do this without signing in.",
                "- [Balance, turnovers & periods](/feature-turnovers)",
                "- [ERP controls, periods & pinned columns](/feature-erp-controls)",
                "- [Print, spreadsheets and XLSX](/feature-print)",
                "- [Grouping, filters and appearance](/feature-grouping)",
                "- [Text-to-View](/feature-text-view)",
                "- [One model, three sites](/feature-sites)",
                "- [Interactive charts](/sales-margin?skdVariant=WarehouseChart)",
                "- [Browse all examples](/demo-features)",
            ].join("\n")}/>
            <Sites$ class_name$={styles.section}>
                <SitesGuide$ markdown$ title$={[
                    "## One model, three sites",
                    "The workspace and Warehouse Portal share stock and warehouse permissions. Sign in to compare the West and East managers. Financial registers (`demo_sku_cost`, `demo_sales`, `demo_expenses`, `demo_settlement`) enforce PostgreSQL RLS separately from stock quantities.",
                ].join("\n\n")}/>
                <Perspectives$ form={form}/>
                <OpenIntegration$ class_name$={styles.integration} title$="Open Integration / MCP ↗" command$={sys_ui_form_command.adjust_value$({title$: "Open integration site", action$: () => openApplicationSite$(form, 3, "www")})}/>
            </Sites$>
            <LocalSection$ class_name$={styles.section}>
                <Local$ markdown$ title$={[
                    "## Try editing locally",
                    "The public demo is read-only. To post sales and payments from this walkthrough, use TypeSer 2.0.10 or later. The 2.0.9 demo covers stock only. Check [Initial setup](/warehouse-setup) for the data loaded here.",
                    "[Restaurant demo](https://restaurant.typeser.com/) · [Showroom](https://okhin.typeser.com/home?demo=orders)",
                ].join("\n\n")}/>
                <LocalSetup$ class_name$={styles.localSetup} title$="Run the demo locally ↗" link$="/#local-setup" target$="_blank" rel$="noopener"/>
            </LocalSection$>
        </Sections$>
        <Philosophy$ markdown$ title$={[
            "### Why TypeSer",
            "A field keeps its TypeScript name in PostgreSQL. Posting, moving-average costing, settlement validation, and RLS live in PostgreSQL.",
        ].join("\n\n")}/>
        <FullPhilosophy$ title$="Read the full TypeSer philosophy ↗" link$="/philosophy.html" target$="_blank" rel$="noopener"/>
    </Form$>;
}
