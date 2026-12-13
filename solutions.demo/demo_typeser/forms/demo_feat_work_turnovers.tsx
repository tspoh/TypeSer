import {attr_ref, attr_scalar, md_form, sys_bool, sys_include_in_interface, sys_timestamp} from "src/platform/metadata/metadata";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "src/platform/types/types";
import type {FForm, Sys_ui_event} from "src/platform/ui/contracts/types-ui";
import type {Ref} from "src/platform/runtime/impl-ref";
import {app_site, demo_feat_decimal, demo_feat_entry_kind, demo_feat_ledger_input, demo_feat_tariff, demo_feat_ui_date, demo_feat_work_entry, demo_subsystems, demo_warehouse, trigger} from "../md";
import {workFeature$} from "../shared-ui/work-features";

import {canCreateInSession$} from "../shared-ui/commerce-format";

// auto code here:
/*<<MD*/
export type Form = typeof demo_feat_work_turnovers
export class demo_feat_work_turnovers extends md_form {
    declare warehouse$: Ref<demo_warehouse>
    declare begin$: Date
    declare end$: Date
    declare tariff_day$: Date
    declare rate$: number
    declare monthly$: boolean
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({route_path$: "features-work-turnovers", include_in_interface$: sys_include_in_interface.yes$, sub_system$: demo_subsystems.ledger$, sites$: [app_site.app$], navigation_text$: "Turnover register, daily storage rates, independent periodic SliceFirst and SliceLast, reservation locks", code$: 2415, description$: "Turnovers, slices & locks"} as const satisfies SpecStaticValues<Form>),
        instanceFields$: () => ({warehouse$: {role: attr_ref, type: demo_warehouse, code$: 1, description$: "Warehouse"}, begin$: {role: attr_scalar, type: sys_timestamp, code$: 2, description$: "Period start"}, end$: {role: attr_scalar, type: sys_timestamp, code$: 3, description$: "Period end"}, tariff_day$: {role: attr_scalar, type: demo_feat_ui_date, code$: 5, description$: "Effective day / slice boundary"}, rate$: {role: attr_scalar, type: demo_feat_decimal, code$: 6, description$: "Rate per pallet per day"}, monthly$: {role: attr_scalar, type: sys_bool, code$: 4, description$: "Monthly buckets"}} as const satisfies SpecFields<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
function FormJSX(form$: FForm<Form>) {
    return workFeature$(form$, demo_warehouse, demo_feat_work_entry, demo_feat_entry_kind, demo_feat_ledger_input,
        trigger.demo_feat_work_summary$, demo_feat_tariff, canCreateInSession$(form$, demo_feat_work_entry))
}
