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
export type Form = typeof demo_warehouse_transfers
export class demo_warehouse_transfers extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "warehouse-transfers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$], navigation_text$: "Two-warehouse transfer, numbering, bulk actions, attachments, print and Excel XLSX", code$: 3463, description$: "Transfers between warehouses", icon$: {width: 24, height: 24, body: "<path fill=\"currentColor\" d=\"m21 9l-4-4v3h-7v2h7v3M7 11l-4 4l4 4v-3h7v-2H7z\"/>"}} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return warehouseJournal$(form$, demo_stock_document, demo_stock_kind.getRef$(refGuid$(demo_stock_kind.transfer$)), true)
}
