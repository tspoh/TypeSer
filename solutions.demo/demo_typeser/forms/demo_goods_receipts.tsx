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
export type Form = typeof demo_goods_receipts
export class demo_goods_receipts extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "goods-receipts", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.stock_documents$, sites$: [app_site.app$], navigation_text$: "Receipt posting, numbering, bulk actions, attachments, print and Excel XLSX", code$: 3461, description$: "Goods receipts", icon$: {width: 24, height: 24, body: "<path fill=\"currentColor\" d=\"M2 12h2v5h16v-5h2v5c0 1.11-.89 2-2 2H4a2 2 0 0 1-2-2zm10 3l5.55-5.46l-1.42-1.41L13 11.25V2h-2v9.25L7.88 8.13L6.46 9.55z\"/>"}} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return warehouseJournal$(form$, demo_stock_document, demo_stock_kind.getRef$(refGuid$(demo_stock_kind.receipt$)), false)
}
