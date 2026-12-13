import type {demo_feat_tariff} from "../md"
import {TypeCapability} from "src/platform/runtime/live-capabilities";
import {Decoration} from "typeser/ui/decoration";
import {sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_button, sys_ui_f_field_label, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_form_command} from "typeser/ui-items";
import {sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {ui_enum_row_actions_show_type, ui_enum_current_row_use, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode} from "typeser/ui-enums";
import {callCustomTrigger$} from "src/platform/runtime/custom-trigger-runtime";
import {operationResponseError$} from "src/platform/runtime/operation-messages";
import type {FForm} from "typeser/ui";
import type {demo_feat_work_turnovers} from "../forms/demo_feat_work_turnovers";
import type {demo_warehouse, demo_feat_work_entry, demo_feat_entry_kind, demo_feat_ledger_input, trigger} from "../md";
import {recordView$, type RecordView$} from "./record-view";
import {featureGuide$} from "./feature-guide";
import styles from "./work-features.module.css";

type WorkHost$ = Pick<FForm<typeof demo_feat_work_turnovers>, "Form$" | "path_$" | "use$" | "createMaterializedItems_$" | "form_class_$" | "warehouse$" | "begin$" | "end$" | "monthly$" | "tariff_day$" | "rate$" | "lifetime_signal_$">

export function workFeature$(form$: WorkHost$, warehouses$: typeof demo_warehouse,
    documents$: typeof demo_feat_work_entry, kinds$: typeof demo_feat_entry_kind, inputs$: typeof demo_feat_ledger_input,
    report$: typeof trigger.demo_feat_work_summary$, tariffs$: typeof demo_feat_tariff, canCreate$: boolean) {
    const {Form$, path_$, createMaterializedItems_$, use$} = form$
    const {Guide$, Result$, PolicyResult$} = createMaterializedItems_$(Decoration)
    const {ReserveGuide$} = createMaterializedItems_$(sys_ui_f_field_label)
    const {Warehouse$, Begin$, End$, AsOf$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Monthly$} = createMaterializedItems_$(sys_ui_f_field_check_box)
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Allocate$, Log$, Policy$, Read$, Open$} = createMaterializedItems_$(sys_ui_f_button)
    const {Entries$} = createMaterializedItems_$(sys_ui_f_dynamic_view<RecordView$<typeof demo_feat_work_entry>>)
    const {Number$, When$, Kind$, Hours$, Amount$, Posted$} = createMaterializedItems_$(sys_ui_f_field)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {PostingTab$, TurnoverTab$, PolicyTab$, ReservationTab$, IndependentTab$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {ReadPolicy$, Reserve$, Consume$} = createMaterializedItems_$(sys_ui_f_button)
    if (form$.warehouse$ === warehouses$.empty_value_$) form$.warehouse$ = warehouses$.getRef$(warehouses$.north$.ref_guid_$)
    form$.begin$ = new Date("2025-01-01T00:00:00Z")
    form$.end$ = new Date("2025-01-15T12:00:00Z")
    const scope$ = () => {
        Entries$.data_path$ = recordView$(documents$, {field$: documents$.fields_$.warehouse$, ref$: form$.warehouse$})
        if (Entries$.source_$) void Entries$.refresh_$()
    }
    scope$()
    use$(path_$.warehouse$)(scope$)

    const createEntry$ = {required_capability$: {type$: documents$.code$, mask$: TypeCapability.create}}
    const openDraft$ = async (kind$: "allocation" | "work" | "policy") => {
        const draft$ = documents$.create_new_$()
        draft$.warehouse$ = form$.warehouse$
        const kindRef$ = kind$ === "policy" ? kinds$.policy$ : kind$ === "allocation" ? kinds$.allocation$ : kinds$.work$
        draft$.kind$ = kinds$.getRef$(kindRef$.ref_guid_$)
        if (kind$ === "policy") draft$.target$ = 24
        else {
            draft$.lines$.addLast({hours$: kind$ === "allocation" ? 3 : 2, rate$: 0})
        }
        await documents$.main_object_form$.open_$({owner$: form$, main$: draft$, view_mode$: ui_enum_form_view_mode.floating$,
            window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$, before_accept$: () => draft$.write_$()})
    }
    let reportRevision$ = 0
    const read$ = async () => {
        const revision$ = ++reportRevision$
        const current$ = () => revision$ === reportRevision$ && !form$.lifetime_signal_$.aborted
        if (form$.warehouse$ === warehouses$.empty_value_$) {
            Result$.title$ = PolicyResult$.title$ = ""
            Read$.enabled$ = ReadPolicy$.enabled$ = false
            return
        }
        const input$ = inputs$.adjust_value$({warehouse$: form$.warehouse$, begin$: form$.begin$, end$: form$.end$, monthly$: form$.monthly$})
        Read$.enabled$ = ReadPolicy$.enabled$ = false
        try {
            const response$ = await callCustomTrigger$(report$, input$)
            if (!current$()) return
            if (!response$.ok) throw operationResponseError$({msg: response$.msg}, "Could not read the work ledger.")
            const value$ = response$.data
            Result$.title$ = "Remaining capacity: " + value$.balance$ + " h\nWorked in period: " + value$.worked$ + " h\n" + value$.buckets$
            PolicyResult$.title$ = "Effective at period end (SliceLast): " + value$.previous$ + "\nNext target (SliceFirst): " + value$.next$
        } catch (error$) {
            if (current$()) PolicyResult$.title$ = Result$.title$ = error$ instanceof Error ? error$.message : String(error$)
        } finally {
            if (current$()) Read$.enabled$ = ReadPolicy$.enabled$ = true
        }
    }
    use$(path_$.warehouse$, path_$.begin$, path_$.end$, path_$.monthly$)(read$)
    void read$()
    const {TariffDay$, Rate$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {SaveRate$, ReadRates$} = createMaterializedItems_$(sys_ui_f_button)
    const {RateResult$} = createMaterializedItems_$(Decoration)
    form$.tariff_day$ = new Date("2025-01-15T00:00:00Z")
    form$.rate$ = 12.5
    const readRates$ = async () => {
        const warehouse$ = form$.warehouse$, day$ = form$.tariff_day$
        const [last$, first$] = await Promise.all([
            tariffs$.slice_last_$(day$, {warehouse$}), tariffs$.slice_first_$(day$, {warehouse$}),
        ])
        if (form$.lifetime_signal_$.aborted || warehouse$ !== form$.warehouse$ || Number(day$) !== Number(form$.tariff_day$)) return
        const display$ = (row$?: demo_feat_tariff) => row$ ? row$.period$.toISOString().slice(0, 10) + " · " + row$.rate$ : "No applicable rate"
        RateResult$.title$ = "Last on or before: " + display$(last$[0]) + "\nFirst on or after: " + display$(first$[0])
    }
    use$(path_$.tariff_day$,path_$.warehouse$)(() => { RateResult$.title$ = "" })
    const addRate$ = async () => {
        try {
            const rate$ = tariffs$.create_record_manager_$({warehouse$: form$.warehouse$, period$: form$.tariff_day$, rate$: form$.rate$})
            await rate$.write_$(false)
            await readRates$()
        } catch (error$) {
            if (!form$.lifetime_signal_$.aborted) RateResult$.title$ = error$ instanceof Error ? error$.message : String(error$)
        }
    }
    return <Form$>
        {featureGuide$(form$, {
            source$: "shared-ui/work-features.tsx",
            proves$: "Record work against warehouse capacity, or price storage by effective day independently of a document.",
            steps$: [
                "Open **Independent periodic** and read the first and last rates for North on January 15.",
                "With document editing access, choose a new day and **Add daily rate**. Read the two slices at that boundary.",
            ],
            excerpt$: "work_turnovers",
            contract$: "PostgreSQL normalizes the register key to a calendar day. A second new rate for the same warehouse and day is rejected.",
        })}
        <Guide$ title$="North has an eight-hour allocation, two time entries and two dated service targets. The January report shows the training ledger until you post your own work for that warehouse."/>
        <Warehouse$ data_path$={path_$.warehouse$}/>
        <Pages$>
          <PostingTab$ title$="Entries and balance">
            <Entries$ row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} class_name$={styles.entries} automatic_object_commands$={false} read_only$>
                <Commands$ auto_fill$={false} command_source$={Entries$}>
                    <Allocate$ command$={sys_ui_form_command.adjust_value$({title$: "New allocation", ...createEntry$, action$: () => openDraft$("allocation")})}/>
                    <Log$ command$={sys_ui_form_command.adjust_value$({title$: "New time entry", ...createEntry$, action$: () => openDraft$("work")})}/>
                    <Policy$ command$={sys_ui_form_command.adjust_value$({title$: "New service target", ...createEntry$, action$: () => openDraft$("policy")})}/>
                    <Open$ current_source$={Entries$.path$.current_data$} command$={sys_ui_form_command.adjust_value$({title$: "Open selected entry", current_row_use$: ui_enum_current_row_use.use$, required_capability$: {type$: documents$.code$, mask$: TypeCapability.view}, action$: () => Entries$.open_current_row_$()})}/>
                </Commands$>
            <Number$ title$="No." data_path$={Entries$.rowPath_$.code$}/>
            <When$ title$="Date" data_path$={Entries$.rowPath_$.date$}/>
            <Kind$ title$="Entry" data_path$={Entries$.rowPath_$.kind$}/>
            <Hours$ title$="Hours" data_path$={Entries$.rowPath_$.total_hours$}/>
            <Amount$ title$="Amount" data_path$={Entries$.rowPath_$.total_amount$}/>
            <Posted$ title$="Posted" data_path$={Entries$.rowPath_$.posted$}/>
        </Entries$>
          </PostingTab$>
          <TurnoverTab$ title$="Turnovers">
            <Begin$ data_path$={path_$.begin$}/>
            <End$ data_path$={path_$.end$}/>
            <Monthly$ data_path$={path_$.monthly$}/>
            <Read$ command$={sys_ui_form_command.adjust_value$({title$: "Read balance and turnovers", action$: read$})}/>
            <Result$ class_name$={styles.report}/>
          </TurnoverTab$>
          <PolicyTab$ title$="Effective policy">
            <AsOf$ title$="As of" data_path$={path_$.end$}/>
            <ReadPolicy$ command$={sys_ui_form_command.adjust_value$({title$: "Read effective targets", action$: read$})}/>
            <PolicyResult$ class_name$={styles.report}/>
          </PolicyTab$>
          <IndependentTab$ title$="Independent periodic">
            <TariffDay$ data_path$={path_$.tariff_day$}/><Rate$ data_path$={path_$.rate$}/>
            <SaveRate$ command$={sys_ui_form_command.adjust_value$({title$: "Add daily rate", required_capability$: {type$: tariffs$.code$, mask$: TypeCapability.create}, action$: addRate$})}/>
            <ReadRates$ command$={sys_ui_form_command.adjust_value$({title$: "Read first and last rates", action$: readRates$})}/>
            <RateResult$ class_name$={styles.report}/>
          </IndependentTab$>
          <ReservationTab$ title$="Concurrent reservation">
            <ReserveGuide$ markdown$ title$={canCreate$
                ? "Allocate three hours to a warehouse. Open two time entries for two hours each. Save both against the same remaining capacity. The server accepts only the entry it can cover."
                : "Read the remaining capacity for North on the first tab. [Run Warehouse locally](https://github.com/tspoh/TypeSer/blob/main/docs/getting-started.md) with work entry access to try two reservations against the same capacity."}/>
            <Reserve$ command$={sys_ui_form_command.adjust_value$({title$: "Allocate three hours", ...createEntry$, action$: () => openDraft$("allocation")})}/>
            <Consume$ command$={sys_ui_form_command.adjust_value$({title$: "Reserve two hours", ...createEntry$, action$: () => openDraft$("work")})}/>
          </ReservationTab$>
        </Pages$>

    </Form$>
}
