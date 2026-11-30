import type {MdJsonInstance, MdModelClassSpec, SpecStatic} from "src/platform/types/types"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {
    type Md_form,
    type Md_root,
    md_form,
    md_persistent,
    registerType,
    value_list_item_any,
} from "src/platform/metadata/metadata"
import {attr_table_wrapper as RuntimeAttrTable} from "src/platform/metadata/tree-wrappers"
import {ui_enum_child_form_items_group} from "src/platform/ui/model/ui-enums"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import {
    sys_ui_f_button,
    sys_ui_f_field_check_box,
    sys_ui_f_field_input,
    sys_ui_f_group_command_bar,
    sys_ui_f_group_page,
    sys_ui_f_group_pages,
    sys_ui_f_group_usual,
    sys_ui_form_command,
} from "src/platform/ui/model/ui-items"
import {withObjectCommandErrors$} from "src/platform/ui/form/standard-object-actions"
import {md_dynamic_view} from "src/platform/query/dynamic-view"
import {assertDynamicViewSettings$} from "src/platform/query/dynamic-view-settings-context"

export type Sys_ui_dynamic_view_properties_parameters = Sys_ui_form_parameters & {
    attribute_type$: md_dynamic_view
    configuration$: Md_root
    main$: md_dynamic_view
}

type SysUiDynamicViewProperties = typeof sys_ui_dynamic_view_properties
export class sys_ui_dynamic_view_properties extends md_form {
    declare static open_$: Md_form["open_$"] & ((parameters: Sys_ui_dynamic_view_properties_parameters) => Promise<unknown>)
    declare parameters$: Sys_ui_dynamic_view_properties_parameters

    static render_form_$(form$: FForm<SysUiDynamicViewProperties>) {
        const {Form$, path_$, createMaterializedItems_$, parameters$: {configuration$, main$}} = form$
        const objectPath$ = path_$ as unknown as Record<string, InstanceType<typeof sys_ui_f_field_input>["data_path$"]>
        const {CommandBar$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
        const {Ok$} = createMaterializedItems_$(sys_ui_f_button)
        const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
        const {QueryPage$} = createMaterializedItems_$(sys_ui_f_group_page)
        const {QueryColumns$, QueryOptions$, QueryText$} = createMaterializedItems_$(sys_ui_f_group_usual)
        const {CustomQuery$} = createMaterializedItems_$(sys_ui_f_field_check_box)
        const {
            MainTable$, KeyType$, KeyFields$, AutoFillAvailableFields$, QueryTextInput$,
        } = createMaterializedItems_$(sys_ui_f_field_input)
        const configurationTypes$ = [...Object.values(configuration$.children)]
        for (let index$ = 0; index$ < configurationTypes$.length; index$++) {
            configurationTypes$.push(...Object.values(configurationTypes$[index$].children ?? {}))
        }
        const mainTableChoices$ = new RuntimeAttrTable<value_list_item_any>([
            {presentation$: "<empty>", value$: null},
            ...configurationTypes$
                .filter(type$ => type$ !== md_persistent && type$.prototype instanceof md_persistent)
                .map(value$ => ({presentation$: String(value$), value$}))
                .sort((left$, right$) => left$.presentation$.localeCompare(right$.presentation$)),
        ])
        form$.accept_dialog_$ = () => withObjectCommandErrors$(form$, async () => {
            if (await form$.finish_input_validation_$() === false) return false
            assertDynamicViewSettings$(main$, "Dynamic View")
            return form$.close$(main$, {skip_before_close$: true})
        }, "Dynamic list settings")
        const okCommand$ = sys_ui_form_command.adjust_value$({title$: "OK", action$: form$.accept_dialog_$})
        return <Form$>
            <CommandBar$ auto_fill$={false} hide_all_actions$><Ok$ command$={okCommand$} default_button$/></CommandBar$>
            <Pages$>
                <QueryPage$ title$="Query">
                    <QueryColumns$ group$={ui_enum_child_form_items_group.always_horizontal$}>
                        <QueryOptions$ group$={ui_enum_child_form_items_group.vertical$} horizontal_stretch$>
                            <CustomQuery$ title$="Custom query" data_path$={objectPath$.custom_query$}/>
                            <MainTable$ title$="Main table"
                                data_path$={objectPath$.main_table$}
                                list_choice_mode$
                                choice_list$={mainTableChoices$}
                                text_edit$={false}
                            />
                            <KeyType$ title$="Key type" data_path$={objectPath$.key_type$}/>
                            <KeyFields$ title$="Key fields" data_path$={objectPath$.key_fields$}/>
                            <AutoFillAvailableFields$ title$="Fill available fields automatically" data_path$={objectPath$.auto_fill_available_fields$}/>
                        </QueryOptions$>
                        <QueryText$ group$={ui_enum_child_form_items_group.vertical$} horizontal_stretch$>
                            <QueryTextInput$ title$="Query text" data_path$={objectPath$.query_text$} horizontal_stretch$/>
                        </QueryText$>
                    </QueryColumns$>
                </QueryPage$>
            </Pages$>
        </Form$>
    }

    static spec_$ = /* @__PURE__ */ registerType(this, {
        staticFieldValues$: () => ({description$: "Dynamic View Properties"} as const satisfies SpecStatic<SysUiDynamicViewProperties>),
    } as const satisfies MdModelClassSpec<SysUiDynamicViewProperties>)
}

export function openDynamicViewProperties$(
    attributeType$: md_dynamic_view,
    resolutionRoot$: Md_root,
    parameters$: Omit<Sys_ui_dynamic_view_properties_parameters, "attribute_type$" | "configuration$" | "main$">,
) {
    const draft$ = md_dynamic_view.adjust_value$(attributeType$.toJSON("0") as MdJsonInstance<md_dynamic_view>, resolutionRoot$)
    draft$.auto_fill_available_fields$ = attributeType$.auto_fill_enabled_$
    return sys_ui_dynamic_view_properties.open_$({
        ...parameters$,
        attribute_type$: attributeType$,
        configuration$: resolutionRoot$,
        embedded_object_$: true,
        main$: draft$,
    })
}
