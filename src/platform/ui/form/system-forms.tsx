import {ui_enum_form_item_spacing as spacing} from "src/platform/ui/model/ui-enums"
import {errorMessage$, isRegisterClass$, isSubtype$} from "src/platform/core/utils"
import {objectIsFolder$} from "src/platform/metadata/hierarchy"
import {version as typeserVersion, license as typeserLicense} from "../../../../package.json"
import {readConfigurationVersion$} from "src/platform/auth/configuration-version"
import {identifierCaption$, metadataPresentation$} from "src/platform/metadata/metadata-representations"
import {referenceManager$, type FieldReferenceChoice$} from "./reference-tools"
import {keyNames$} from "src/platform/core/key-names"
import {sys_ui_all_functions} from "./all-functions"
export {sys_ui_all_functions}
import type {sys_ui_find_references, sys_ui_delete_marked_objects, sys_ui_reference_settings} from "./reference-forms";
import type {sys_ui_recalculate_totals} from "./register-totals";
import type {JSX} from "react";
import {sys_ui_f_field_blob_picture} from "src/platform/ui/field/FieldPicture";
import {sys_ui_f_field_blob_file} from "src/platform/ui/field/FieldFile";
import {md_blob, metadataFieldId$, sys_blob_mode} from "src/platform/metadata/metadata";
import type {ReactNode} from "react";
import {STORE_PATH} from "src/platform/core/constants";
import type {FForm, RuntimeTreeCell, RuntimeUiClassProps} from "src/platform/ui/contracts/types-ui";
import {MdModelClassSpec, SpecFields, SpecStatic} from "src/platform/types/types";
import {attr_collection, attr_collection_list, attr_memory, attr_tree, attr_scalar, attr_unknown, md_independent_info_register, type attr_field, type Md_object, type Md_persistent, type Md_root, md_form, md_memory_object, md_object, md_persistent, registerType, sys_integer, type sys_ui_characteristic_value_draft, value_list_item_any,} from "src/platform/metadata/metadata";
import {attr_table_wrapper as RuntimeAttrTable, type attr_tree_wrapper as RuntimeAttrTree} from "src/platform/metadata/tree-wrappers";
import {ui_enum_column_edit_mode, ui_enum_dialog_return_code, ui_enum_form_view_mode, ui_enum_form_window_open_lock_mode, ui_enum_question_dialog_mode, ui_enum_row_actions_show_type, ui_enum_table_representation,} from "src/platform/ui/model/ui-enums";
import {type Sys_ui_form_parameters,} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_button, sys_ui_f_field, sys_ui_f_field_check_box, sys_ui_f_field_input, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_list_view, sys_ui_f_table_view, sys_ui_f_tree_view, sys_ui_form_command} from "src/platform/ui/model/ui-items";
import styles from "src/platform/styles/ui-forms.module.css";
import {valuesIncludingInherited} from "src/platform/core/helpers";
import {autoCheckBoxProps$, isAutoObjectFieldVisible$} from "src/platform/ui/form/auto-object-field-policy";
import type {Tree} from "src/platform/metadata/impl-tree";
import {console_log} from "src/platform/auth/pre-helpers";
import {autoDynamicViewGuid$, md_dynamic_view} from "src/platform/query/dynamic-view";
import {type dynamic_view_stub_row, sys_ui_f_dynamic_view} from "src/platform/query/dynamic-view-ui";
import {dynamicViewSourceParent$} from "src/platform/query/dynamic-view-settings-context";
import {replaceListGroupingFields$} from "src/platform/query/list-options";
import {q_group_field} from "src/platform/query/query-metadata";
import {isRef$, strictPersistentGuidForType$} from "src/platform/runtime/impl-ref";
import type {CharacteristicValueEditor$} from "src/platform/metadata/metadata";
import type {ObjectCharacteristicValuesDraft$} from "src/platform/runtime/characteristic-object-runtime";
import type {Sys_ui_form_on_fill_check_processing_event} from "src/platform/ui/contracts/types-ui-events";
import {normalizeDevelopmentAccount$} from "src/platform/auth/auth-intent";
import {sys_string} from "src/platform/metadata/metadata";
import {Decoration} from "src/platform/ui/field/decoration/Decoration";
import type {UiFormCloseOperation$, UiQueryInteraction$} from "src/platform/ui/contracts/ui-query-interaction";


export class sys_ui_development_account extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters$: Sys_ui_form_parameters & {on_accept$: (account$: string) => void}) => Promise<unknown>)
    declare account$: string
    declare error$: string
    declare parameters$: Sys_ui_form_parameters & {on_accept$: (account$: string) => void}

    static render_form_$(form$: FForm<typeof sys_ui_development_account>) {
        const {Form$, path_$, createMaterializedItems_$, use$} = form$;
        const {Account$} = createMaterializedItems_$(sys_ui_f_field_input);
        const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar);
        const {Ok$} = createMaterializedItems_$(sys_ui_f_button);
        const {Error$} = createMaterializedItems_$(Decoration);
        use$(path_$.error$)(() => { Error$.title$ = form$.error$; });
        const accept$ = sys_ui_form_command.adjust_value$({title$: "OK", action$: () => {
            try {
                const account$ = normalizeDevelopmentAccount$(form$.account$);
                // Invoke while the OK gesture is active so the browser can open the auth popup.
                form$.parameters$.on_accept$(account$);
                form$.close$(undefined, {skip_before_close$: true});
            } catch (error$) {
                form$.error$ = errorMessage$(error$, "Development login failed.");
            }
        }});
        return <Form$ maximizable$={false} resizable$={false}>
            <Account$ data_path$={path_$.account$} title$="Development account" default_item$/>
            <Error$/>
            <Commands$ auto_fill$={false} hide_all_actions$><Ok$ command$={accept$} default_button$/></Commands$>
        </Form$>;
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Development login"} as const satisfies SpecStatic<typeof sys_ui_development_account>),
        instanceFields$: () => ({account$: {role: attr_scalar, type: sys_string}, error$: {role: attr_scalar, type: sys_string}} as const satisfies SpecFields<typeof sys_ui_development_account>),
    } as const satisfies MdModelClassSpec<typeof sys_ui_development_account>)
}

export type Sys_ui_default_list_parameters = Sys_ui_form_parameters & Partial<Omit<FieldReferenceChoice$, "row$">> & {
    list_class$: Md_root
    reference_filter_$?: {field$: import("src/platform/metadata/metadata").attr_field, refs$: readonly import("src/platform/runtime/impl-ref").Ref<md_persistent>[]}
    choice_mode$?: boolean
}

export type Sys_ui_default_list = typeof sys_ui_default_list
export class sys_ui_default_list extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters: Sys_ui_default_list_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_default_list_parameters

    static render_form_$(form$: FForm<Sys_ui_default_list>) {
        const {Form$, createMaterializedItems_$, parameters$: {list_class$, choice_mode$}} = form$
        const persistent$ = isSubtype$(list_class$, md_persistent)
        const register$ = isRegisterClass$(list_class$)
        if (!persistent$ && !register$) {
            throw new Error(`Default dynamic list requires a persistent class or register: ${list_class$.name$}`)
        }
        if (choice_mode$ && !persistent$) throw new Error(`Register list cannot be opened in choice mode: ${list_class$.name$}`)
        const dynamicView$ = md_dynamic_view.adjust_value$({
            ref$: autoDynamicViewGuid$(list_class$ as Md_object),
            main_table$: list_class$ as Md_object,
        }) as md_dynamic_view<dynamic_view_stub_row>
        const {FormCommandBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {DynamicList$} = createMaterializedItems_$(sys_ui_f_dynamic_view)
        const listGuide$ = persistent$ && !choice_mode$ ? list_class$.default_list_guide_$?.() : undefined
        const {ListGuide$} = createMaterializedItems_$(Decoration)
        const groupFields$ = persistent$ && !choice_mode$ ? list_class$.default_list_group_fields_$?.() : undefined
        if (groupFields$?.length) {
            replaceListGroupingFields$(dynamicView$.settings$.addLast({}).structure$, groupFields$.map(field$ =>
                q_group_field.adjust_value$({use$: true, field$: {path$: [metadataFieldId$(field$)]}})))
        }
        DynamicList$.representation$ = !groupFields$?.length && dynamicViewSourceParent$(dynamicView$)
            ? ui_enum_table_representation.tree$ : ui_enum_table_representation.list$
        if (persistent$ && !choice_mode$ && DynamicList$.representation$ === ui_enum_table_representation.tree$) {
            DynamicList$.initial_tree_view_level$ = list_class$.default_list_tree_level_$?.() ?? 0
        }
        const {Select$, Create$, Refresh$} = createMaterializedItems_$(sys_ui_f_button)
        form$.set_main_item_$(DynamicList$)
        const floating$ = choice_mode$ || form$.parameters$.view_mode$ === ui_enum_form_view_mode.floating$
        if (persistent$ && !floating$ && list_class$.default_list_preview_title_$ &&
            !form$.parameters$.new_row_$ && !form$.parameters$.open_row_$ && form$.parameters$.row_url_$ === undefined &&
            new URLSearchParams(form$.parameters$.route_search_$).get("preview") === "new") {
            const title$ = list_class$.default_list_preview_title_$()
            DynamicList$.before_initial_load$ = () => {
                // A remount or a link to an existing row must not reopen the draft.
                DynamicList$.before_initial_load$ = undefined
                const url$ = new URL(window.location.href)
                url$.searchParams.delete("preview")
                window.history.replaceState(window.history.state, "", url$)
                void sys_ui_memory_object_properties.open_$({
                    owner$: form$, main$: list_class$.create_new_$(), embedded_object_$: true, title$,
                    view_mode$: ui_enum_form_view_mode.floating$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$,
                })
            }
        }
        if (choice_mode$) {
            const updateSelect$ = () => { Select$.enabled$ = DynamicList$.reference_row_selectable_$() }
            form$.use$(DynamicList$.path$.current_row$)(updateSelect$)
            updateSelect$()
        }
        return <Form$>
            {listGuide$ && <ListGuide$ title$={listGuide$.title$} link$={listGuide$.link$}/>}
            <FormCommandBar$ auto_fill$={!choice_mode$} hide_all_actions$={choice_mode$}>
                {choice_mode$ && <Select$ standard_command_key$={keyNames$.select_choice$} command_source$={DynamicList$} default_button$/>}
                {choice_mode$ && <Create$ standard_command_key$={keyNames$.create_choice$} command_source$={DynamicList$}/>}
                {choice_mode$ && <Refresh$ standard_command_key$={keyNames$.refresh$} command_source$={DynamicList$}/>}
            </FormCommandBar$>
            <DynamicList$ data_path$={dynamicView$} settings_identity$="default-list" choice_mode$={choice_mode$}
                row_actions_show_type$={choice_mode$ ? ui_enum_row_actions_show_type.dont_show$ : ui_enum_row_actions_show_type.auto$}
                vertical_stretch$={floating$ ? undefined : true}
                class_name$={floating$ ? styles.collectionView : undefined}
                fixed_row_height$={(list_class$ as Md_persistent & {list_row_height$: number}).list_row_height$}/>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({code$: -2200, description$: "Default List"} as const satisfies SpecStatic<Sys_ui_default_list>),
    } as const satisfies MdModelClassSpec<Sys_ui_default_list>)
}

export type Sys_ui_do_query_box_parameters = Sys_ui_form_parameters & {
    query_text$: string | JSX.Element
    buttons$: ui_enum_question_dialog_mode | RuntimeAttrTable<value_list_item_any>
    timeout$?: number
    default_button$?: unknown
    timeout_button$?: unknown
    /** Supplied only by the owning RuntimeForm's actual close request. */
    close_operation_$?: UiFormCloseOperation$
    on_query_ready_$?: (interaction$: UiQueryInteraction$) => void
}

type QueryBoxButton = {
    presentation$: string
    value$: unknown
}

function questionDialogButtons$(mode$: ui_enum_question_dialog_mode): readonly ui_enum_dialog_return_code[] {
    const code$ = ui_enum_dialog_return_code
    if (mode$ === ui_enum_question_dialog_mode.ok$) return [code$.ok$]
    if (mode$ === ui_enum_question_dialog_mode.ok_cancel$) return [code$.ok$, code$.cancel$]
    if (mode$ === ui_enum_question_dialog_mode.yes_no$) return [code$.yes$, code$.no$]
    if (mode$ === ui_enum_question_dialog_mode.yes_no_cancel$) return [code$.yes$, code$.no$, code$.cancel$]
    if (mode$ === ui_enum_question_dialog_mode.retry_cancel$) return [code$.retry$, code$.cancel$]
    throw new Error(`Unsupported question dialog mode: ${mode$}`)
}

function queryBoxButtons$(buttons$: Sys_ui_do_query_box_parameters["buttons$"]): QueryBoxButton[] {
    const result$ = buttons$ instanceof RuntimeAttrTable
        ? [...buttons$].map(row$ => ({
            presentation$: row$.presentation$ || String(row$.value$ ?? ""),
            value$: row$.value$,
        }))
        : questionDialogButtons$(buttons$).map(value$ => ({
            presentation$: String(value$),
            value$,
        }))
    if (!result$.length) throw new Error("Query box buttons must not be empty")
    return result$
}

function isCancelButton$(button$: QueryBoxButton) {
    return button$.value$ === ui_enum_dialog_return_code.cancel$ ||
        button$.presentation$.trim().toLocaleLowerCase() === "cancel"
}

type QueryBoxContentProps = {
    form$: FForm<typeof sys_ui_do_query_box>
    query_text$: string | JSX.Element
    children?: ReactNode
}

function QueryBoxContent({
    query_text$,
    children,
}: QueryBoxContentProps) {
    return <div style={{display: "grid", gap: "1rem", minWidth: "20rem"}}>
        <div style={{maxWidth: "40ch", overflowWrap: "anywhere", whiteSpace: typeof query_text$ === "string" ? "pre-wrap" : undefined}}>
            {query_text$}
        </div>
        {children}
    </div>
}

type SysUiDoQueryBox = typeof sys_ui_do_query_box
export class sys_ui_do_query_box extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters: Sys_ui_do_query_box_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_do_query_box_parameters
    declare remaining_timeout$: number
    declare query_interaction_$?: UiQueryInteraction$

    static render_form_$(form$: FForm<SysUiDoQueryBox>) {
        const parameters$ = form$.parameters$
        const timeout$ = parameters$.timeout$ ?? 0
        if (timeout$ < 0) throw new Error(`Query box timeout must not be negative: ${timeout$}`)
        const buttons$ = queryBoxButtons$(parameters$.buttons$)
        const cancelButton$ = buttons$.find(isCancelButton$)
        ;(form$ as any)[STORE_PATH].remaining_timeout$ = timeout$
        const {Content$} = form$.createItems_$(QueryBoxContent)
        const {QueryMenu$} = form$.createMaterializedItems_$(sys_ui_f_group_command_bar)
        const queryButtonItems$ = form$.createMaterializedItems_$(sys_ui_f_button)
        const registeredButtons$ = new Map<ui_enum_dialog_return_code, sys_ui_f_button>()
        const operation$ = parameters$.close_operation_$
        if (operation$ && (operation$.owner$ !== form$.owner_form_$ ||
            operation$.owner$.get_close_operation_$() !== operation$)) {
            throw new Error("Query close operation must be the owner's current close request")
        }
        const current$ = () => !form$.lifetime_signal_$.aborted && !operation$?.signal$.aborted
        let timeoutButtonItem$: sys_ui_f_button | undefined
        const queryButtons$ = buttons$.map((button$, index$) => {
            const QueryButton$ = queryButtonItems$[`QueryButton${index$}$`]
            if (button$.value$ instanceof ui_enum_dialog_return_code) {
                if (registeredButtons$.has(button$.value$)) throw new Error("Query result code must identify exactly one button")
                registeredButtons$.set(button$.value$, QueryButton$)
            }
            const isTimeout$ = Object.is(button$.value$, parameters$.timeout_button$)
            if (isTimeout$) timeoutButtonItem$ = QueryButton$
            const command$ = sys_ui_form_command.adjust_value$({
                title$: `${button$.presentation$}${isTimeout$ && timeout$ > 0 ? ` (${timeout$})` : ""}`,
                action$: () => current$() && form$.close$(button$.value$, {skip_before_close$: true}),
            })
            return <QueryButton$
                key={QueryButton$.name$}
                command$={command$}
                default_button$={Object.is(button$.value$, parameters$.default_button$)}
            />
        })
        const interaction$: UiQueryInteraction$ = {
            form$, close_operation_$: operation$,
            get_button_$: code$ => current$() ? registeredButtons$.get(code$) : undefined,
            get_target_$(code$) {
                const target$ = interaction$.get_button_$(code$)?.interaction_$?.get_targets_$()
                    .find(target$ => target$.accessible$)
                if (!target$) return
                return {
                    element$: target$.element$, in_menu$: target$.in_menu$,
                    get rect$() { return target$.rect$ },
                    get accessible$() { return current$() && target$.accessible$ },
                    activate_$: signal$ => current$() && !signal$.aborted
                        ? target$.activate_$(signal$) : Promise.resolve(false),
                }
            },
        }
        form$.query_interaction_$ = interaction$
        const cancelled$ = () => form$.close$(undefined, {skip_before_close$: true})
        operation$?.signal$.addEventListener("abort", cancelled$, {once: true})
        form$.on_dispose_$(() => operation$?.signal$.removeEventListener("abort", cancelled$))
        if (operation$?.signal$.aborted) cancelled$()
        else parameters$.on_query_ready_$?.(interaction$)
        let timer$: ReturnType<typeof setInterval> | undefined
        if (timeout$ > 0) {
            timer$ = setInterval(() => {
                const remaining$ = form$.remaining_timeout$ - 1
                form$.remaining_timeout$ = remaining$
                if (timeoutButtonItem$) {
                    const timeoutButton$ = buttons$.find(button$ => Object.is(button$.value$, parameters$.timeout_button$))
                    timeoutButtonItem$.title$ = `${timeoutButton$?.presentation$ ?? ""}${remaining$ > 0 ? ` (${remaining$})` : ""}`
                }
                if (remaining$ > 0) return
                if (timer$) clearInterval(timer$)
                form$.close$(ui_enum_dialog_return_code.timeout$, {skip_before_close$: true})
            }, 1000)
        }
        const {Form$} = form$
        return <Form$ maximizable$={false} resizable$={false}
            on_before_close$={event$ => {
                if (event$.exit$ || !cancelButton$) return
                event$.cancel$ = true
                queueMicrotask(() => form$.close$(cancelButton$.value$, {skip_before_close$: true}))
            }}
            on_close$={() => {
                if (timer$) clearInterval(timer$)
            }}
        >
            <Content$
                form$={form$}
                query_text$={parameters$.query_text$}
            >
                <QueryMenu$ class_name$={styles.queryBoxMenu} hide_all_actions$ auto_fill$={false}>
                    {queryButtons$}
                </QueryMenu$>
            </Content$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Query Box"} as const satisfies SpecStatic<SysUiDoQueryBox>),
        instanceFields$: () => ({
            remaining_timeout$: {role: attr_scalar, type: sys_integer},
        } as const satisfies SpecFields<SysUiDoQueryBox>),
    } as const satisfies MdModelClassSpec<SysUiDoQueryBox>)
}

export type Sys_ui_memory_object_properties_parameters = Sys_ui_form_parameters & {
    main$: md_object
    auto_fill_check$?: boolean
    field_input_properties$?: ReadonlyMap<string, Omit<RuntimeUiClassProps<typeof sys_ui_f_field_input>, "children" | "data_path$">>
    initialize_editor_$?: (form$: Pick<FForm<typeof md_form>, "use$" | "accept_$" | "request_close_$"> & {readonly path_$: md_object}) => void
    characteristic_editor$?: CharacteristicValueEditor$
    on_fill_check_processing$?: Sys_ui_form_on_fill_check_processing_event
}

type SysUiMemoryObjectProperties = typeof sys_ui_memory_object_properties

function bindCharacteristicValueInput$(form$: FForm<SysUiMemoryObjectProperties>, input$: sys_ui_f_field_input,
    binding$: CharacteristicValueEditor$, propertyPath$: unknown) {
    const draft$ = form$.parameters$.main$
    let revision$ = 0
    const synchronize$ = (changed$: boolean) => {
        const request$ = ++revision$
        const property$ = Reflect.get(draft$, binding$.property$.name$)
        input$.read_only$ = true
        input$.input_hint$ = ""
        if (changed$) Reflect.set(draft$, binding$.value$.name$, null)
        if (!isRef$(property$) || property$ === property$.metadata_$.empty_value_$) return
        const stillCurrent$ = () => !form$.lifetime_signal_$.aborted && revision$ === request$ &&
            Reflect.get(draft$, binding$.property$.name$) === property$
        void property$.get_object_$().then(definition$ => {
            if (!stillCurrent$()) return
            const definitionType$ = (definition$ as (md_persistent & {type$?: Md_root}) | undefined)?.type$
            if (!definitionType$) throw new Error("The characteristic definition has no available value type")
            input$.type_restriction$ = definitionType$
            input$.read_only$ = false
        }).catch(error$ => {
            if (stillCurrent$()) input$.input_hint$ = errorMessage$(error$)
        })
    }
    synchronize$(false)
    form$.use$(propertyPath$)(() => synchronize$(true))
}

type CharacteristicForm$ = Pick<FForm<SysUiMemoryObjectProperties>, "createMaterializedItems_$" | "use$" | "lifetime_signal_$"> & {
    characteristic_values_$?: unknown
    readonly path_$: {readonly characteristic_values_$?: unknown}
}

export function objectCharacteristicItems$(form$: CharacteristicForm$, occurrence$: ObjectCharacteristicValuesDraft$ | undefined) {
    if (!occurrence$) return null
    const draft$ = occurrence$
    const {CharacteristicGroup$} = form$.createMaterializedItems_$(sys_ui_f_group_usual)
    const {CharacteristicHeading$} = form$.createMaterializedItems_$(Decoration)
    const editorItems$ = form$.createMaterializedItems_$(sys_ui_f_field_input)
    const mounted$ = new Map<string, ReturnType<typeof form$.createMaterializedItems_$<typeof sys_ui_f_field_input>>[string]>()
    form$.characteristic_values_$ = draft$.records_$
    const recordsPath$ = form$.path_$.characteristic_values_$ as typeof draft$.records_$
    let scopeFields$: readonly attr_field[] | undefined
    let unbindScope$: (() => void) | undefined
    let request$: AbortController | undefined

    const scopeValue$ = (field$?: attr_field) => {
        if (!field$) return null
        const type$ = field$.value_type$ as Md_persistent
        const value$: unknown = Reflect.get(draft$.object$, field$.name$)
        if (value$ == null || Object.is(value$, type$.empty_value_$)) return null
        if (!isRef$(value$) || value$.metadata_$ !== type$) throw new Error("Invalid characteristic scope value")
        return strictPersistentGuidForType$(type$, value$.ref_guid_$, "Characteristic scope")
    }

    async function load$() {
        if (form$.lifetime_signal_$.aborted) return
        request$?.abort()
        const controller$ = new AbortController()
        request$ = controller$
        CharacteristicGroup$.visible$ = true
        CharacteristicHeading$.title$ = "Loading characteristics…"
        for (const field$ of mounted$.values()) field$.read_only$ = true
        try {
            const kind$ = scopeValue$(scopeFields$?.[0])
            const matches$ = scopeFields$ && scopeFields$.length > 1
                ? Object.fromEntries(scopeFields$.slice(1).map(field$ => [metadataFieldId$(field$), scopeValue$(field$)])) : undefined
            const result$ = await draft$.read_$(kind$, controller$.signal, matches$)
            if (form$.lifetime_signal_$.aborted || controller$.signal.aborted) return
            if (!scopeFields$) {
                scopeFields$ = result$.scope_fields$
                if (scopeFields$.length) {
                    const paths$ = scopeFields$.map(field$ => Reflect.get(form$.path_$, field$.name$))
                    unbindScope$ = form$.use$(...paths$)(() => void load$())
                    if (scopeValue$(scopeFields$[0]) !== kind$) return void load$()
                }
            } else if (scopeFields$.length !== result$.scope_fields$.length ||
                scopeFields$.some((field$, index$) => field$ !== result$.scope_fields$[index$])) {
                throw new Error("Characteristic applicability changed while the form was open")
            }
            const entries$ = draft$.receive_$(result$)
            if (!entries$) return void load$()
            const active$ = new Set(entries$.map(entry$ => entry$.ref$))
            for (const [ref$, field$] of mounted$) {
                if (!active$.has(ref$)) field$.parent$ = undefined
            }
            entries$.forEach((entry$, index$) => {
                const field$ = mounted$.get(entry$.ref$) ?? editorItems$[`Characteristic_${entry$.ref$.replaceAll("-", "")}$`]
                if (!mounted$.has(entry$.ref$)) {
                    field$.data_path$ = recordsPath$[entry$.ref$].value$
                    field$.clear_button$ = true
                    mounted$.set(entry$.ref$, field$)
                }
                field$.title$ = entry$.title$
                field$.type_restriction$ = entry$.value_type$
                field$.read_only$ = false
                ;(field$ as typeof field$ & {item_order_$: number}).item_order_$ = index$ + 1
                field$.parent$ = CharacteristicGroup$ as unknown as NonNullable<typeof field$.parent$>
            })
            CharacteristicHeading$.title$ = "Characteristics"
            CharacteristicGroup$.visible$ = result$.available$ && entries$.length > 0
            CharacteristicGroup$.update_$()
        } catch (error$) {
            if (form$.lifetime_signal_$.aborted || controller$.signal.aborted) return
            for (const field$ of mounted$.values()) field$.parent$ = undefined
            CharacteristicHeading$.title$ = errorMessage$(error$)
        }
    }

    draft$.reload_editor_$ = load$
    form$.lifetime_signal_$.addEventListener("abort", () => {
        if (draft$.reload_editor_$ === load$) draft$.reload_editor_$ = undefined
        request$?.abort()
        unbindScope$?.()
    }, {once: true})
    void load$()
    return <CharacteristicGroup$ title$="Characteristics" vertical_spacing$={spacing.single$}>
        <CharacteristicHeading$/>
    </CharacteristicGroup$>
}

export class sys_ui_memory_object_properties extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters: Sys_ui_memory_object_properties_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_memory_object_properties_parameters
    declare characteristic_values_$?: Record<string, sys_ui_characteristic_value_draft>

    static render_form_$(form$: FForm<SysUiMemoryObjectProperties>) {
        const {Form$, path_$, createMaterializedItems_$, parameters$} = form$
        const fieldInputProperties$ = parameters$.field_input_properties$
        const autoFillCheck$ = Reflect.get(parameters$, Reflect.ownKeys({auto_fill_check$: 1})[0]) as boolean | undefined
        const onFillCheckProcessing$ = Reflect.get(parameters$, Reflect.ownKeys({on_fill_check_processing$: 1})[0]) as
            Sys_ui_form_on_fill_check_processing_event | undefined
        const objectPath$ = path_$ as unknown as Record<string, InstanceType<typeof sys_ui_f_field_input>["data_path$"]>

        const visibleFields$ = valuesIncludingInherited(parameters$.main$.metadata_$.fields_$)
            .filter(field$ => isAutoObjectFieldVisible$(field$, true, parameters$.main$.metadata_$, objectIsFolder$(parameters$.main$)) &&
                (!(parameters$.main$ instanceof value_list_item_any) || !fieldInputProperties$ || fieldInputProperties$.has(field$.name$)))
        if (parameters$.main$ instanceof md_independent_info_register && parameters$.main$.metadata_$.fields_$.period$) {
            const period$ = parameters$.main$.metadata_$.fields_$.period$
            visibleFields$.sort((a$, b$) => Number(b$ === period$) - Number(a$ === period$))
        }
        const fields$ = visibleFields$.filter(field$ => !(field$ instanceof attr_collection))
            .map(field$ => {
            const fName = field$.name$;
            const name = `Property_${fName}`;
            const valueType$ = field$.value_type$
            const inputProperties$ = fieldInputProperties$?.get(fName)
            const check$ = !inputProperties$?.password_mode$ && autoCheckBoxProps$(valueType$)
            if (check$) {
                const Check$ = createMaterializedItems_$(sys_ui_f_field_check_box)[name]
                return <Check$ key={name} data_path$={objectPath$[fName]} read_only$={inputProperties$?.read_only$} {...check$}/>
            }
            const blobType$ = valueType$ && isSubtype$(valueType$, md_blob)
                ? valueType$ as typeof md_blob : undefined
            const Field$ = createMaterializedItems_$(blobType$?.mode$ === sys_blob_mode.picture$
                ? sys_ui_f_field_blob_picture
                : blobType$?.mode$ === sys_blob_mode.data$ ? sys_ui_f_field_blob_file : sys_ui_f_field_input)[name];
            const characteristic$ = parameters$.characteristic_editor$
            if (characteristic$?.value$ === field$) {
                bindCharacteristicValueInput$(form$, Field$ as typeof Field$ & sys_ui_f_field_input,
                    characteristic$, objectPath$[characteristic$.property$.name$])
            }
            return <Field$ key={name} data_path$={objectPath$[fName]}
                {...form$.parameters$.choice_fields_$?.get(fName)} {...inputProperties$}/>
            })
        const collections$ = visibleFields$.filter(field$ => field$ instanceof attr_collection)
        const characteristicGroup$ = parameters$.object_characteristics_$ && objectCharacteristicItems$(form$, parameters$.object_characteristics_$)
        const collectionPages$ = collections$.map(field$ => {
            const fieldName$ = field$.name$
            const Page$ = createMaterializedItems_$(sys_ui_f_group_page)[`Page_${fieldName$}`]
            const View$ = field$ instanceof attr_tree ? sys_ui_f_tree_view : sys_ui_f_table_view
            const Table$ = createMaterializedItems_$(View$)[`Table_${fieldName$}`]
            const TableCommandBar$ = createMaterializedItems_$(sys_ui_f_group_command_bar)[`TableCommandBar_${fieldName$}`]
            const rowFields$ = field$ instanceof attr_collection_list
                ? [value_list_item_any.fields_$.value$]
                : valuesIncludingInherited(field$.value_type$!.fields_$)
            const rowPath$ = Table$.rowPath_$ as Record<string, unknown>
            const columns$ = rowFields$.map(rowField$ => {
                const rowFieldName$ = rowField$.name$
                const check$ = autoCheckBoxProps$(rowField$.value_type$)
                const Column$ = createMaterializedItems_$(check$ ? sys_ui_f_field_check_box : sys_ui_f_field)[`Column_${fieldName$}_${rowFieldName$}`]
                return <Column$ key={Column$.name$} {...check$}
                    title$={rowField$.description$ || identifierCaption$(rowFieldName$)}
                    data_path$={rowPath$[rowFieldName$]}/>
            })
            return <Page$ key={Page$.name$} title$={field$.description$ || identifierCaption$(fieldName$)}>
                <Table$ read_only$={field$.frozen$ === true} data_path$={objectPath$[fieldName$]} class_name$={styles.collectionView}>
                    <TableCommandBar$/>
                    {columns$}
                </Table$>
            </Page$>
        })
        let content$: ReactNode = [...fields$, characteristicGroup$]
        if (collections$.length) {
            const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
            const {DataPage$} = createMaterializedItems_$(sys_ui_f_group_page)
            content$ = <Pages$>
                <DataPage$ title$="Data">{fields$}{characteristicGroup$}</DataPage$>
                {collectionPages$}
            </Pages$>
        }
        const {CommandBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        return <Form$ maximizable$={!form$.embedded_object_$ || visibleFields$.length > 1} resizable$={!form$.embedded_object_$ || visibleFields$.length > 1} auto_fill_check$={autoFillCheck$}
            on_fill_check_processing$={onFillCheckProcessing$}>
            <CommandBar$/>
            {content$}
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Memory Object Properties"} as const satisfies SpecStatic<SysUiMemoryObjectProperties>),
        instanceFields$: () => ({
            characteristic_values_$: {role: attr_unknown, type: null, stored_data$: true},
        } as const satisfies SpecFields<SysUiMemoryObjectProperties>),
    } as const satisfies MdModelClassSpec<SysUiMemoryObjectProperties>)
}

export type Sys_ui_collection_attribute_form = "tree" | "list" | "table"
export type Sys_ui_collection_view_parameters = Sys_ui_form_parameters & {
    collection$: Tree<any>
    attribute_form$: Sys_ui_collection_attribute_form
    row_type$: Md_root
    check_mode$?: boolean
    on_accept_state$?: (state$: {readonly modified$: boolean}) => void
}

type SysUiCollectionView = typeof sys_ui_collection_view
export class sys_ui_collection_view extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters: Sys_ui_collection_view_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_collection_view_parameters
    declare collectionView$: RuntimeAttrTree<any>

    static render_form_$(form$: FForm<SysUiCollectionView>) {
        const {Form$, createMaterializedItems_$, parameters$: {collection$, attribute_form$, row_type$, check_mode$}} = form$
        const View$ = attribute_form$ === "tree"
            ? sys_ui_f_tree_view
            : attribute_form$ === "list" ? sys_ui_f_list_view : sys_ui_f_table_view
        const {CollectionView$} = createMaterializedItems_$(View$)
        form$.set_main_item_$(CollectionView$, true)
        const {CommandBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {Ok$, Cancel$} = createMaterializedItems_$(sys_ui_f_button)
        form$.accept_dialog_$ = async () => {
            if (await form$.finish_input_validation_$() === false) return false
            form$.parameters$.on_accept_state$?.({modified$: form$.modified$})
            return form$.close$(collection$, {skip_before_close$: true})
        }
        const okCommand$ = sys_ui_form_command.adjust_value$({title$: "OK", action$: form$.accept_dialog_$})
        const cancelCommand$ = sys_ui_form_command.adjust_value$({title$: "Cancel", action$: () => form$.request_close_$(undefined, {discard_changes$: true})})
        const rowPath$ = CollectionView$.rowPath_$ as Record<string, unknown>
        const fields$ = isSubtype$(row_type$, value_list_item_any) ? [row_type$.fields_$.value$] : valuesIncludingInherited(row_type$.fields_$)
        const columns$ = fields$.map(field$ => {
            const fieldName$ = field$.name$
            const check$ = autoCheckBoxProps$(field$.value_type$)
            const Column$ = createMaterializedItems_$(check$ ? sys_ui_f_field_check_box : sys_ui_f_field)[`Column_${fieldName$}`]
            return <Column$ title$={field$.description$ || identifierCaption$(fieldName$)} {...check$} {...form$.parameters$.choice_fields_$?.get(fieldName$)}
                {...(check_mode$ && {read_only$: true})} data_path$={rowPath$[fieldName$]}/>
        })
        if (check_mode$) {
            const {Check$} = createMaterializedItems_$(sys_ui_f_field_check_box)
            columns$.unshift(<Check$ title$="" show_in_header$={false}
                data_path$={rowPath$.check$}
                edit_mode$={ui_enum_column_edit_mode.directly$}
            />)
        }
        return <Form$ maximizable$={!check_mode$} resizable$={!check_mode$}>
            <CommandBar$ auto_fill$={!check_mode$} hide_all_actions$={check_mode$}><Ok$ command$={okCommand$} default_button$/><Cancel$ command$={cancelCommand$}/></CommandBar$>
            <CollectionView$ data_path$={collection$} class_name$={styles.collectionView}
                row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} change_row_set$={!check_mode$}>
                {columns$}
            </CollectionView$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Collection View"} as const satisfies SpecStatic<SysUiCollectionView>),
        instanceFields$: () => ({
            collectionView$: {role: attr_tree, type: md_memory_object, main_field$: true},
        } as const satisfies SpecFields<SysUiCollectionView>),
    } as const satisfies MdModelClassSpec<SysUiCollectionView>)
}

export type Sys_ui_type_choice_parameters = Sys_ui_form_parameters & {
    collection$: Tree<any>
    row_type$: Md_root
    on_accept_state$?: (state$: {readonly modified$: boolean}) => void
}

export type Sys_ui_type_choice = typeof sys_ui_type_choice
export class sys_ui_type_choice extends md_form {
    declare static open_$: typeof md_form.open_$ & ((parameters: Sys_ui_type_choice_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_type_choice_parameters

    static render_form_$(form$: FForm<Sys_ui_type_choice>) {
        const {Form$, createMaterializedItems_$, parameters$: {collection$, row_type$}} = form$
        if (!row_type$.fields_$.value$) throw new Error(`Type choice row ${row_type$.name} has no value$ field`)
        const {Types$} = createMaterializedItems_$(sys_ui_f_list_view)
        form$.set_main_item_$(Types$, true)
        const {Check$} = createMaterializedItems_$(sys_ui_f_field_check_box)
        const {Type$} = createMaterializedItems_$(sys_ui_f_field)
        const {CommandBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {Ok$, Cancel$} = createMaterializedItems_$(sys_ui_f_button)
        form$.accept_dialog_$ = async () => {
            if (await form$.finish_input_validation_$() === false) return false
            form$.parameters$.on_accept_state$?.({modified$: form$.modified$})
            return form$.close$(collection$, {skip_before_close$: true})
        }
        const okCommand$ = sys_ui_form_command.adjust_value$({title$: "OK", action$: form$.accept_dialog_$})
        const cancelCommand$ = sys_ui_form_command.adjust_value$({title$: "Cancel", action$: () => form$.request_close_$(undefined, {discard_changes$: true})})
        const rowPath$ = Types$.rowPath_$ as Record<string, unknown>
        return <Form$ maximizable$={false} resizable$={false}>
            <CommandBar$ auto_fill$={false} hide_all_actions$><Ok$ command$={okCommand$} default_button$/><Cancel$ command$={cancelCommand$}/></CommandBar$>
            <Types$ data_path$={collection$} class_name$={styles.collectionView}
                row_actions_show_type$={ui_enum_row_actions_show_type.dont_show$} change_row_set$={false}>
                <Check$ title$="" show_in_header$={false} data_path$={rowPath$.check$} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Type$ title$="Type" data_path$={rowPath$.value$} read_only$/>
            </Types$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Type Choice"} as const satisfies SpecStatic<Sys_ui_type_choice>),
    } as const satisfies MdModelClassSpec<Sys_ui_type_choice>)
}

function AboutDetails$({application$, configuration$, user$}: {application$: string, configuration$: string, user$: string}) {
    return <section className={styles.aboutDetails} aria-label="Application information">
        <dl><dt>Application</dt><dd>{application$}</dd>
            <dt>TypeSer</dt><dd>{typeserVersion}</dd>
            <dt>Configuration</dt><dd>{configuration$}</dd>
            <dt>User</dt><dd>{user$}</dd></dl>
        <p><a href="https://github.com/tspoh/TypeSer#readme" target="_blank" rel="noreferrer">Documentation</a>
            {" · "}<a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noreferrer">{typeserLicense}</a></p>
    </section>
}

export class sys_ui_about extends md_form {
    declare parameters$: Sys_ui_form_parameters & {user$: string}
    declare static open_$: typeof md_form.open_$ & ((parameters$: sys_ui_about["parameters$"]) => Promise<unknown>)
    static render_form_$(form$: FForm<typeof sys_ui_about>) {
        const {parameters$: {classes$, application_context$}} = referenceManager$(form$)
        const version$ = readConfigurationVersion$(application_context$.init$.configuration_version)
        const {Form$} = form$, {Details$} = form$.createItems_$(AboutDetails$)
        return <Form$ maximizable$={false} resizable$={false}><Details$ application$={metadataPresentation$(classes$[0])}
            configuration$={version$ ? `PostgreSQL ${version$.pg_version} · Deployment ${version$.deploy_version}` : "Unversioned"}
            user$={form$.parameters$.user$}/></Form$>
    }
    static spec_$ = /* @__PURE__ */ registerType(this, {staticFieldValues$: () => ({description$: "About TypeSer"})})
}

export type StandardForms = {
    sys_ui_about: typeof sys_ui_about
    sys_ui_find_references: typeof sys_ui_find_references
    sys_ui_delete_marked_objects: typeof sys_ui_delete_marked_objects
    sys_ui_recalculate_totals: typeof sys_ui_recalculate_totals
    sys_ui_all_functions: typeof sys_ui_all_functions
    sys_ui_reference_settings: typeof sys_ui_reference_settings
    sys_ui_development_account?: typeof sys_ui_development_account
    sys_ui_default_list: typeof sys_ui_default_list
    sys_ui_do_query_box: typeof sys_ui_do_query_box
    sys_ui_memory_object_properties: typeof sys_ui_memory_object_properties
    sys_ui_collection_view: typeof sys_ui_collection_view
    sys_ui_type_choice: typeof sys_ui_type_choice
}

export function doQueryBox$(
    query_text$: string | JSX.Element,
    buttons$: Sys_ui_do_query_box_parameters["buttons$"],
    timeout$ = 0,
    default_button$?: unknown,
    title$?: string,
    timeout_button$?: unknown,
    opening_parameters$: Omit<Partial<Sys_ui_do_query_box_parameters>, "query_text$" | "buttons$" | "timeout$" | "default_button$" | "title$" | "timeout_button$"> = {},
) {
    if (timeout$ < 0) return Promise.reject(new Error(`Query box timeout must not be negative: ${timeout$}`))
    return sys_ui_do_query_box.open_$({
        ...opening_parameters$,
        query_text$,
        buttons$,
        timeout$,
        default_button$,
        title$: title$ ?? "",
        timeout_button$,
        window_opening_mode$: opening_parameters$.window_opening_mode$ ?? ui_enum_form_window_open_lock_mode.lock_whole_interface$,
        view_mode$: opening_parameters$.view_mode$ ?? ui_enum_form_view_mode.floating$,
    })
}
