// auto imports here:
/*<<MD*/
import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_stock_document, demo_stock_kind, demo_subsystems} from "../md";
import type {Ref} from "typeser/ref";
/*MD>>*/
// custom imports here:
import {refGuid$} from "typeser/ref";
import {warehouseJournal$} from "../warehouse-journal";

// auto code here:
/*<<MD*/
export type Form = typeof demo_minimum_stock_levels
export class demo_minimum_stock_levels extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "minimum-stock-levels", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$], navigation_text$: "Daily minimum stock thresholds, numbering, bulk actions, attachments, print and Excel XLSX", code$: 3485, description$: "Minimum stock levels", icon$: {width: 24, height: 24, body: "<path fill=\"currentColor\" d=\"M12 2a10 10 0 0 1 10 10a10 10 0 0 1-10 10A10 10 0 0 1 2 12A10 10 0 0 1 12 2m0 2a8 8 0 0 0-8 8c0 2.4 1 4.5 2.7 6c1.4-1.3 3.3-2 5.3-2s3.8.7 5.3 2c1.7-1.5 2.7-3.6 2.7-6a8 8 0 0 0-8-8m-2 1.89c.38.01.74.26.9.65l1.29 3.23l.1.23c.71.13 1.3.6 1.57 1.26c.41 1.03-.09 2.19-1.12 2.6s-2.19-.09-2.6-1.12c-.26-.66-.14-1.42.29-1.98l-.1-.26l-1.29-3.21l-.01-.03c-.2-.51.05-1.09.56-1.3c.13-.05.26-.07.41-.07M14 6a1 1 0 0 1 1 1a1 1 0 0 1-1 1a1 1 0 0 1-1-1a1 1 0 0 1 1-1m3 3a1 1 0 0 1 1 1a1 1 0 0 1-1 1a1 1 0 0 1-1-1a1 1 0 0 1 1-1M7 9a1 1 0 0 1 1 1a1 1 0 0 1-1 1a1 1 0 0 1-1-1a1 1 0 0 1 1-1\"/>"}} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return warehouseJournal$(form$, demo_stock_document, demo_stock_kind.getRef$(refGuid$(demo_stock_kind.minimum$)), false)
}
