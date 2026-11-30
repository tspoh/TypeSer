// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import {app_site, demo_subsystems} from "../md";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:
import {applicationSiteUrl$, formApplicationContext$} from "src/platform/runtime/application-context"

import {FormWarehousePerspectives} from "../warehouse-perspectives"
import styles from "../feature-list.module.css"
import {featureGuide$} from "../feature-guide";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_sites
export class demo_feat_sites extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-sites", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.developer$, sites$: [app_site.app$], navigation_text$: "Site projections, custom branding, Warehouse Portal, manager perspectives and the MCP endpoint", code$: 3493, description$: "One model, three sites"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    const {Intro$, Stock$} = createMaterializedItems_$(Decoration)
    const {Matrix$} = form$.createItems_$(SiteMatrix)
    const {Perspectives$} = form$.createItems_$(FormWarehousePerspectives)
    return <Form$>
        <Intro$ title$="Compare the registered destinations in this installation. Each site has its own entry point and shares the warehouse database."/>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_sites.tsx",
            proves$: "Serve a managed ERP workspace, a branded portal and an MCP integration from one warehouse configuration.",
            steps$: [
                "Compare the three site registrations and open the Warehouse Portal.",
                "Open the integration site. When signed in, compare the West and East perspectives below.",
            ],
            excerpt$: "sites",
            contract$: "Save Sites writes each site's metadata and CSS projection. The integration client receives neither warehouse forms nor warehouse styles.",
        })}
        <Matrix$ form={form$}/>
        <Perspectives$ form={form$}/>
        <Stock$ title$="Open SKU stock in this workspace" link$="/sku-stock"/>
    </Form$>
}

function SiteMatrix({form}: {form: FForm<Form>}) {
    const context = formApplicationContext$(form)
    const sites = [
        {id: 2, name: "ERP workspace", token: "app$", role: "Managed forms, document journals and developer examples."},
        {id: 4, name: "Warehouse Portal", token: "warehouse$", role: "A branded stock dashboard using the same warehouse permissions."},
        {id: 3, name: "MCP integration", token: "integration$", role: "Request tools, OAuth discovery and an embedded widget."},
    ]
    return <div className={styles.siteTable}><table><caption>Sites registered for this configuration</caption>
        <thead><tr><th scope="col">Site</th><th scope="col">Delivery</th><th scope="col">Destination</th></tr></thead>
        <tbody>{sites.map(site => {
            const origin = context && applicationSiteUrl$(context, site.id, "prefer-www")
            return <tr key={site.id}><th scope="row"><code>{site.token}</code></th><td>{site.role}</td><td>
                {origin ? <a href={new URL("/home",origin).href} target="_blank" rel="noopener">{site.name} ↗</a> : "Unregistered in this environment"}
            </td></tr>
        })}</tbody>
    </table></div>
}
