// auto imports here:
/*<<MD*/
import {attr_scalar, md_form, sys_include_in_interface, sys_string} from "src/platform/metadata/metadata";
import {app_site, demo_subsystems} from "../md";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import {sys_ui_f_map} from "src/platform/ui/map/Map";
import type {Ref} from "src/platform/runtime/impl-ref";
/*MD>>*/
// custom imports here:
import {featureGuide$} from "../feature-guide";
import {gridProvider$} from "../link-map";
import {GoogleMapsSession$} from "src/platform/ui/map/google-maps-session";
import type {MapSource$} from "src/platform/ui/map/map-provider";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_link_map
export class demo_feat_link_map extends md_form {
    declare selection$: string
    declare browser_key$: string
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "feature-map", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.forms$, sites$: [app_site.app$], navigation_text$: "Embedded map, coordinates, markers", code$: 2504, description$: "Interactive map"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({selection$: {role: attr_scalar, type: sys_string, code$: 1}, browser_key$: {role: attr_scalar, type: sys_string, code$: 2}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$} = form$
    const {Instructions$, Feedback$} = createMaterializedItems_$(Decoration)
    const {Actions$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Enable$} = createMaterializedItems_$(sys_ui_f_button)
    const {Grid$, Google$} = createMaterializedItems_$(sys_ui_f_map<string>)
    const {Selected$, Key$} = createMaterializedItems_$(sys_ui_f_field_input)
    const points$ = [
        {key$: "berlin", title$: "Berlin", latitude$: 52.52, longitude$: 13.405},
        {key$: "paris", title$: "Paris", latitude$: 48.857, longitude$: 2.352},
        {key$: "brussels", title$: "Brussels", latitude$: 50.85, longitude$: 4.352},
    ]
    form$.selection$ = "brussels"
    const source$: MapSource$<string> = {points_$: () => points$, selected_$: () => form$.selection$,
        select_$: key$ => { form$.selection$ = key$ }, total_$: points$.length, loaded_$: points$.length}
    const google$ = new GoogleMapsSession$(async () => ({api_key$: form$.browser_key$.trim()}))
    form$.on_dispose_$(() => google$.dispose_$())
    Grid$.source_$ = source$
    Grid$.provider_$ = async () => gridProvider$()
    Grid$.dependencies_$ = [Selected$]
    Google$.source_$ = source$
    Google$.provider_$ = () => google$.provider_$()
    Google$.dependencies_$ = [Selected$]
    Google$.visible$ = false
    const enable$ = () => {
        if (!form$.browser_key$.trim()) { Feedback$.title$ = "Enter the restricted browser key first."; return }
        Google$.visible$ = true
        Feedback$.title$ = "Open the Google map to request its SDK."
    }
    return <Form$>
        {featureGuide$(form$, {
            source$: "forms/demo_feat_link_map.tsx",
            proves$: "Let a dispatcher select the same visit from a marker or a list.",
            steps$: [
                "Open **Regional grid** and select a city.",
                "Choose a different marker and compare the selected visit. The regional grid works without a map-provider key.",
            ],
            excerpt$: "link_map",
            contract$: "Both controls use one selection key in the form draft. The optional external map provider is activated explicitly.",
        })}
        <Instructions$ title$="Open the regional grid and choose a city below the map. Select another marker on the grid and compare the selected visit. To try the Google provider, enter a browser key restricted to this origin, enable Google Maps, then open the second map. The key stays in this form until sent to Google."/>
        <Selected$ data_path$={path_$.selection$} title$="Selected visit" read_only$/>
        <Grid$ title$="Regional grid"/>
        <Key$ data_path$={path_$.browser_key$} title$="Optional Google Maps browser key"/>
        <Actions$ auto_fill$={false} hide_all_actions$>
            <Enable$ command$={sys_ui_form_command.adjust_value$({title$: "Enable Google Maps", action$: enable$})}/>
        </Actions$>
        <Feedback$ />
        <Google$ title$="Google Maps"/>

    </Form$>
}
