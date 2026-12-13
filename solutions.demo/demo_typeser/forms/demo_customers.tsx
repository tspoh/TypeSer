import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_counterparty, demo_subsystems} from "../md";
import type {Ref} from "typeser/ref";
import {counterpartyList$} from "../shared-ui/counterparty-list";

// auto code here:
/*<<MD*/
export type Form = typeof demo_customers
export class demo_customers extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "customers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_catalogs$, sites$: [app_site.app$], navigation_text$: "Customers for sales invoices and receivable settlements", code$: 3530, description$: "Customers"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return counterpartyList$(form$, demo_counterparty, "customer")
}
