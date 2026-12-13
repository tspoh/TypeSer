import {md_form, sys_include_in_interface} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import {app_site, demo_sku, demo_subsystems} from "../md";
import type {Ref} from "src/platform/runtime/impl-ref";
import {featureGuide$} from "../shared-ui/feature-guide";
import {recordView$} from "../shared-ui/record-view";
import {featureList$} from "../shared-ui/feature-list";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_grouping
export class demo_feat_grouping extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-grouping", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.views$, sites$: [app_site.app$], navigation_text$: "Multi-level grouping, list settings, conditional appearance, quick filters", code$: 2140, description$: "Grouping, filters & appearance"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$} = form$
    const view$ = recordView$(demo_sku, {field$: demo_sku.fields_$.is_group$, value$: false})
    return <Form$>{featureGuide$(form$, {
            source$: "shared-ui/feature-list.tsx",
            proves$: "Answer an inventory question by grouping, filtering and formatting the same live SKU list.",
            steps$: [
                "Choose **Group by → Item kind** and expand **Ingredient** to find Rolled oats.",
                "In **Configure list**, add a unit filter or an appearance rule and finish editing.",
            ],
            excerpt$: "grouping",
            contract$: "The dynamic list queries PostgreSQL with the active settings, and the database applies the caller's row policies.",
        })}{featureList$(form$, view$,
        "Choose Group by → Item kind. Expand Ingredient to see its SKUs, then filter by unit of measure and sort by Item name.",
        "Open Configure list to add a second grouping level or apply a configured style to the SKU code. Remove your filter to compare all items.", false, "grouping-items", 0)}

    </Form$>
}
