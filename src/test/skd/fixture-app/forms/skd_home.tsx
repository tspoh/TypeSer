import {md_form} from "typeser";
import type {MdModelClassSpec, SpecStatic, SpecStaticValues, BL, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Ref} from "typeser/ref";
/*<<MD*/
export type Form = typeof skd_home
export class skd_home extends md_form {
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({sites$: [], main_home_form$: true, code$: 120, description$: "SKD Test Home"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

function FormJSX(_form: FForm<Form>) {
    return <div style={{padding: 16}}><h1>SKD Test Application</h1><p>Isolated test configuration for SKDI-01–10.</p></div>;
}
