// auto imports here:
/*<<MD*/
import {md_form} from "typeser";
import type {MdModelClassSpec, SpecStatic, SpecStaticValues} from "typeser/types";
import type {FForm} from "typeser/ui";
import {app_site} from "../md";
/*MD>>*/
// custom imports here:
import {Decoration} from "typeser/ui/decoration";

// auto code here:
/*<<MD*/
export type Form = typeof empty_home;
export class empty_home extends md_form {
    declare static readonly render_form_$: typeof FormJSX;
    static spec_$: MdModelClassSpec<Form> = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({code$: 104, description$: "Home", route_path$: "home", sites$: [app_site.app$], main_home_form$: true} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>;
}
/*MD>>*/

// custom code here:
function FormJSX(form: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form;
    const {Content$} = createMaterializedItems_$(Decoration);
    return <Form$><Content$ title$="Blank application"/></Form$>;
}
