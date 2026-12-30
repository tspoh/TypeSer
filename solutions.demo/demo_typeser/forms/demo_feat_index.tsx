import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_subsystems, configuration} from "../md";
import {Decoration} from "typeser/ui/decoration";
import {app_manager} from "typeser/app-manager";
import type {Ref} from "typeser/ref";
import {sys_ui_f_group_usual} from "typeser/ui-items";
import {withNavigationContext$} from "src/platform/auth/requested-user";
import styles from "../shared-ui/feature-list.module.css";


// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_index
export class demo_feat_index extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "demo-features", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.features$, sites$: [app_site.app$], navigation_text$: "Developer examples, working forms and source guides", code$: 2123, description$: "Developer guide"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Intro$} = createMaterializedItems_$(Decoration)
    const manager$ = () => form$.layout_states_$.manager$ as FForm<typeof app_manager> | undefined
    const pages$ = Object.values(configuration.children).filter((type$): type$ is typeof md_form =>
        type$.prototype instanceof md_form && type$ !== demo_feat_index && (type$ as typeof md_form).sub_system$?.parent$ === demo_subsystems.features$)
    const sections$ = [
        {group$: demo_subsystems.ledger$, related$: [["SKU stock", "/sku-stock"], ["Goods receipts", "/goods-receipts"]]},
        {group$: demo_subsystems.views$, related$: [["Items (SKUs)", "/items"], ["SKU stock", "/sku-stock"]]},
        {group$: demo_subsystems.developer$, related$: [["Warehouse Portal", "/api/sites/public/4/home"], ["Requests", "/requests"]]},
        {group$: demo_subsystems.security$, related$: [["Warehouse access", "/warehouse-access"], ["Attachments", "/attachments"]]},
        {group$: demo_subsystems.model$, related$: [["Properties by item kind", "/item-kind-properties"], ["Items (SKUs)", "/items"]]},
        {group$: demo_subsystems.forms$, related$: [["Goods receipts", "/goods-receipts"], ["Warehouses", "/warehouses"]]},
    ]
    const groups$ = createMaterializedItems_$(sys_ui_f_group_usual)
    const labels$ = createMaterializedItems_$(Decoration)
    const link$ = (id$: string, title$: string, href$: string) => {
        const Link$ = labels$[`Link${id$}$`]
        const external$ = href$.startsWith("/api/sites/")
        const route$ = external$ ? href$ : withNavigationContext$(href$)
        return <Link$ key={id$} title$={title$} link$={route$} target$={external$ ? "_blank" : undefined}
            rel$={external$ ? "noopener" : undefined} onNavigate$={external$ ? undefined : () => { void manager$()?.navigate_$?.(route$) }}/>
    }
    return <Form$>
        <Intro$ title$="Choose a working example, try it, then open Guide & source to see the implementation. The warehouse links take you to the same mechanisms in daily use." class_name$={styles.exercise}/>
        {sections$.map(({group$, related$}, index$) => {
            const Section$ = groups$[`Section${index$}$`], Cards$ = groups$[`Cards${index$}$`]
            const Purpose$ = labels$[`Purpose${index$}$`], Related$ = groups$[`Related${index$}$`]
            return <Section$ key={index$} title$={group$.description$} show_title$ horizontal_stretch$>
                <Purpose$ title$={group$.navigation_text$} class_name$={styles.observation}/>
                <Cards$ class_name$={styles.cards}>
                    {pages$.filter(page$ => page$.sub_system$ === group$).map(page$ => {
                        const Card$ = groups$[`Card${page$.code$}$`], Summary$ = labels$[`Summary${page$.code$}$`]
                        return <Card$ key={page$.name$} class_name$={styles.card}>
                            {link$(String(page$.code$), page$.description$, "/" + page$.route_path$)}
                            <Summary$ title$={page$.navigation_text$}/>
                        </Card$>
                    })}
                    {group$ === demo_subsystems.ledger$ && <groups$.ChartCard$ class_name$={styles.card}>
                        {link$("WarehouseChart", "Interactive charts", "/sales-margin?skdVariant=WarehouseChart")}
                        <labels$.ChartSummary$ title$="Compare sales and gross profit by warehouse. Choose a bar to see the invoices behind it."/>
                    </groups$.ChartCard$>}
                </Cards$>
                <Related$ class_name$={styles.related}>{related$.map(([title$, path$], at$) => link$(`Related${index$}_${at$}`, title$, path$))}</Related$>
            </Section$>
        })}
    </Form$>
}
