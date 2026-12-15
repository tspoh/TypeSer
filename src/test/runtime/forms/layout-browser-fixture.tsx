import {erp_editor, erp_fixture} from "./erp-controls-browser-fixture"
import {sys_ui_f_field_blob_file} from "src/platform/ui/field/FieldFile"
import {sys_ui_f_field_blob_picture} from "src/platform/ui/field/FieldPicture"
import {sys_ui_f_field_spreadsheet_document} from "src/platform/spreadsheet/field"
import {emptyDocument} from "src/platform/spreadsheet/schema"
import {sys_ui_f_map} from "src/platform/ui/map/Map"
import {Decoration} from "src/platform/ui/field/decoration/Decoration"
import {sys_ui_f_field_label, sys_ui_f_field_check_box, sys_ui_f_group_command_bar, sys_ui_f_group_buttons} from "src/platform/ui/model/ui-items"
import type {BlobValue$} from "src/platform/runtime/impl-blob"
import {md_blob} from "src/platform/metadata/metadata"
import {ui_enum_form_item_spacing as spacing, ui_enum_items_and_titles_align_variant as alignment} from "src/platform/ui/model/ui-enums"
import {installUiIntentGuards$} from "src/platform/runtime/app-manager"
import {LiveCapabilities$, TypeCapability} from "src/platform/runtime/live-capabilities"
import {note_detail, note_fields, note_group, note_record, note_editor} from "../nested-path-fixture"
import {grid_metadata, grid_editor, owned_card, required_card, theme_scope_editor, tree_sort_editor} from "../table-footer-checks"
import {sys_ui_memory_object_properties} from "src/platform/ui/form/system-forms"
import {rootReact} from "src/platform/auth/pre-helpers"
import {attr_memory, attr_ref, attr_scalar, attr_table, md_catalog, md_form, md_memory_object, md_metadata, sys_string100} from "src/platform/metadata/metadata"
import type {Ref} from "src/platform/runtime/impl-ref"
import type {MdModelClassSpec} from "src/platform/types/types"
import {initMetadata} from "src/platform/metadata/metadata-init"
import type {attr_table_wrapper} from "src/platform/metadata/tree-wrappers"
import type {ApplicationContext$} from "src/platform/runtime/application-context"
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms"
import type {FForm} from "src/platform/ui/contracts/types-ui"
import {uiElementAccessible$} from "src/platform/ui/contracts/ui-interaction"
import {uiTargetAccessible$} from "src/platform/ui/contracts/ui-tabs-interaction"
import {FormPortal} from "src/platform/ui/common/form-portal"
import {RuntimeForm} from "src/platform/ui/form/runtime-form"
import {sys_ui_f_button, sys_ui_f_field_input, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_popup, sys_ui_f_group_usual, sys_ui_f_table_view, sys_ui_form_command} from "src/platform/ui/model/ui-items"
import {ui_enum_child_form_items_group as group, ui_enum_form_item_title_location as title,
    ui_enum_form_window_open_lock_mode, ui_enum_item_horizontal_location as horizontal, ui_enum_through_align, ui_enum_usual_group_behavior, ui_enum_usual_group_representation} from "src/platform/ui/model/ui-enums"

class destination extends md_catalog {
    static spec_$: MdModelClassSpec<typeof destination> = {staticFieldValues$: () => ({code$: 63104})}
}
class sample_row extends md_memory_object {
    declare first$: string
    declare second$: string
    declare third$: string
    static spec_$: MdModelClassSpec<typeof sample_row> = {staticFieldValues$: () => ({code$: 63101}), instanceFields$: () => ({
        first$: {role: attr_scalar, type: sys_string100, code$: 1}, second$: {role: attr_scalar, type: sys_string100, code$: 2},
        third$: {role: attr_scalar, type: sys_string100, code$: 3},
    })}
}
class path_fields extends md_memory_object {
    declare Text$: string
    declare label$: string
    static spec_$: MdModelClassSpec<typeof path_fields> = {staticFieldValues$: () => ({code$: 63105}), instanceFields$: () => ({
        Text$: {role: attr_scalar, type: sys_string100, code$: 1},
        label$: {role: attr_scalar, type: sys_string100, code$: 2},
    })}
}
class path_record extends md_memory_object {
    declare items$: path_fields
    static spec_$: MdModelClassSpec<typeof path_record> = {staticFieldValues$: () => ({code$: 63106}),
        instanceFields$: () => ({items$: {role: attr_memory, type: path_fields, code$: 1}})}
}
class path_editor extends md_form {
    declare parameters$: Sys_ui_form_parameters & {main$: path_record, exact$: boolean}
    static spec_$: MdModelClassSpec<typeof path_editor> = {
        static$: () => ({owner$: path_record}),
        staticFieldValues$: () => ({code$: 63107, main_object_form$: true}),
    }
    static render_form_$(form$: FForm<typeof path_editor>) {
        const {Text$} = form$.createMaterializedItems_$(sys_ui_f_field_input)
        return <form$.Form$><Text$ title$="Control" data_path$={form$.parameters$.exact$
            ? form$.path_$.items$.Text$ : form$.path_$.items$.label$}/></form$.Form$>
    }
}
class layout_editor extends md_form {
    declare text$: string
    declare file$: BlobValue$
    declare target$: Ref<destination>
    declare rows$: attr_table_wrapper<sample_row>
    static spec_$: MdModelClassSpec<typeof layout_editor> = {staticFieldValues$: () => ({code$: 63102}), instanceFields$: () => ({
        file$: {role: attr_scalar, type: md_blob, code$: 4},
        text$: {role: attr_scalar, type: sys_string100, code$: 1}, rows$: {role: attr_table, type: sample_row, code$: 2},
        target$: {role: attr_ref, type: destination, code$: 3},
    })}
    static render_form_$(form$: FForm<typeof layout_editor>) {
        const {createMaterializedItems_$: items$, Form$, path_$} = form$
        const {Pages$, Inner$} = items$(sys_ui_f_group_pages)
        const {Narrow$, Wide$, Tall$, Hidden$, NestedA$, NestedB$} = items$(sys_ui_f_group_page)
        const {Column$, Row$, ElasticGroup$, RigidGroup$, Nested$, Collapsed$, Popup$, Custom$, Adaptive$, TableGroup$, Dynamic$, Edge$, AutoParent$, AutoChild$, ReferenceGroup$, Memos$, Upper$, Lower$, ScrollGroup$} = items$(sys_ui_f_group_usual)
        const fields$ = items$(sys_ui_f_field_input)
        const {Actions$} = items$(sys_ui_f_group_popup)
        const {Inspect$} = items$(sys_ui_f_button)
        const {Records$} = items$(sys_ui_f_table_view<typeof form$.rows$>)
        if (location.search.includes("sizing")) {
            const params = new URLSearchParams(location.search)
            const css = params.has("css")
            const props = (name: string) => ({class_name$: css ? "fls-css fls-" + name : undefined,
                width$: 12, height$: 2, horizontal_stretch$: false, vertical_stretch$: false})
            const {Label$} = items$(sys_ui_f_field_label), {Check$} = items$(sys_ui_f_field_check_box)
            const {Picture$} = items$(sys_ui_f_field_blob_picture), {File$} = items$(sys_ui_f_field_blob_file)
            const {Sheet$} = items$(sys_ui_f_field_spreadsheet_document), {Map$} = items$(sys_ui_f_map)
            const {Note$} = items$(Decoration), {Bar$} = items$(sys_ui_f_group_command_bar), {Buttons$} = items$(sys_ui_f_group_buttons)
            const {BarButton$, CompactButton$, MenuButton$} = items$(sys_ui_f_button)
            const command = sys_ui_form_command.adjust_value$({title$: "Inspect", action$: () => {}})
            Map$.source_$ = {points_$: () => [], selected_$: () => undefined, select_$: () => {}, total_$: 0, loaded_$: 0}
            return <Form$ title$="Measured controls" scale$={Number(params.get("scale")) || 100}
                width$={50} height$={20} class_name$={params.has("window-css") ? "fls-window" : undefined}>
                <fields$.Editor$ {...props("input")} html_id$="fls-input" data_path$={path_$.text$} title_location$={title.none$}/>
                <fields$.Unbound$ {...props("unbound")} html_id$="fls-unbound" title_location$={title.none$}/>
                <Label$ {...props("label")} html_id$="fls-label" title$="Label"/>
                <Check$ {...props("check")} title$="Active"/>
                <Picture$ {...props("picture")} html_id$="fls-picture" data_path$="" title_location$={title.none$}/>
                <File$ {...props("file")} data_path$={path_$.file$}/>
                <Map$ {...props("map")}/><Sheet$ {...props("sheet")} document$={emptyDocument()}/>
                <Note$ {...props("decoration")} title$="Note"/>
                <Inspect$ {...props("button")} command$={command}/>
                <Column$ {...props("group")} group$={group.vertical$} vertical_spacing$={spacing.auto$}><fields$.Child$ data_path$={path_$.text$}/></Column$>
                <Pages$ {...props("pages")}><Narrow$ {...props("page")} title$="Page"><fields$.TabField$ data_path$={path_$.text$}/></Narrow$></Pages$>
                <Bar$ {...props("bar")} auto_fill$={false}><BarButton$ command$={command}/></Bar$>
                <Buttons$ {...props("buttons")}><CompactButton$ command$={command}/></Buttons$>
                <Actions$ {...props("popup")} title$="Menu"><MenuButton$ command$={command}/></Actions$>
                <Records$ {...props("table")} data_path$={path_$.rows$} header_height$={2} footer$ footer_height$={2}>
                    <fields$.First$ title$="First" data_path$={Records$.rowPath_$.first$} footer_text$="Total"/>
                </Records$>
            </Form$>
        }
        return <Form$ title$="Layout fixture">
            <Pages$ horizontal_stretch$ vertical_stretch$>
                <Narrow$ title$="Narrow">
                    <Column$ group$={group.vertical$} horizontal_stretch$ child_items_title_location$={title.left$}
                        items_and_titles_align$={alignment.items_left_titles_left$} through_align$={ui_enum_through_align.use$}>
                        <fields$.Elastic$ title$="Elastic" data_path$={path_$.text$} horizontal_stretch$ auto_max_width$={false}/>
                        <fields$.Fixed$ title$="Fixed width" data_path$={path_$.text$} width$={12} horizontal_stretch$={false}/>
                        <Nested$ group$={group.vertical$} through_align$={ui_enum_through_align.use$}>
                            <fields$.Long$ title$="A long nested caption" width$={14} data_path$={path_$.text$}/>
                        </Nested$>
                        <Row$ group$={group.always_horizontal$} horizontal_stretch$ horizontal_spacing$={spacing.single$}>
                            <ElasticGroup$ group$={group.vertical$} horizontal_stretch$>
                                <fields$.InElastic$ title$="Stretch X" data_path$={path_$.text$} horizontal_stretch$ auto_max_width$={false}/>
                            </ElasticGroup$>
                            <RigidGroup$ group$={group.vertical$} horizontal_stretch$={false}>
                                <fields$.InRigid$ title$="Fixed X" data_path$={path_$.text$} width$={8} horizontal_stretch$={false}/>
                            </RigidGroup$>
                        </Row$>
                        <Adaptive$ group$={group.horizontal_if_possible$}>
                            {["One","Two","Three"].map(name$ => {const Field$ = fields$[name$]; return <Field$ key={name$} title$={name$} data_path$={path_$.text$} width$={8} horizontal_stretch$={false}/>})}
                        </Adaptive$>
                        <Collapsed$ title$="Details" behavior$={ui_enum_usual_group_behavior.collapsible$} show_title$ representation$={ui_enum_usual_group_representation.strong_separation$}>
                            <fields$.Detail$ title$="Detail field" data_path$={path_$.text$}/>
                        </Collapsed$>
                        <Popup$ title$="Popup group" behavior$={ui_enum_usual_group_behavior.pop_up$}>
                            <fields$.PopupValue$ title$="Popup field" data_path$={path_$.text$}/>
                        </Popup$>
                        <Edge$ group$={group.vertical$} horizontal_stretch$ child_items_horizontal_align$={horizontal.right$} child_items_title_location$={title.top$}>
                            <fields$.AtRight$ title$="Right" width$={9} data_path$={path_$.text$} horizontal_stretch$={false}/>
                        </Edge$>
                        <AutoParent$ group$={group.vertical$}><AutoChild$ group$={group.vertical$}>
                            <fields$.AutoLeaf$ title$="Auto" width$={8} data_path$={path_$.text$} horizontal_stretch$={false}/>
                        </AutoChild$></AutoParent$>
                        <ReferenceGroup$ group$={group.vertical$}>
                            <fields$.TypedRef$ title$="Reference" data_path$={path_$.target$} auto_max_width$={false}/>
                        </ReferenceGroup$>
                        <Dynamic$ group$={group.vertical$}/>
                        <Actions$ title$="Fixture actions"><Inspect$ enabled$={false} command$={sys_ui_form_command.adjust_value$({title$: "Inspect", action$: () => {}})}/></Actions$>
                        <Custom$ class_name$="authored-layout" group$={group.always_horizontal$} vertical_spacing$={spacing.double$} show_title$ title$="Unused heading">
                            <fields$.CustomField$ title$="Authored" data_path$={path_$.text$}/>
                        </Custom$>
                    </Column$>
                </Narrow$>
                <Wide$ title$="Wide">
                    <TableGroup$ group$={group.vertical$}>
                        <Records$ title$="Wide records" data_path$={path_$.rows$} height_in_table_rows$={8}>
                            <fields$.First$ title$="First" data_path$={Records$.rowPath_$.first$} width$={35} horizontal_stretch$={false}/>
                            <fields$.Second$ title$="Second" data_path$={Records$.rowPath_$.second$} width$={35} horizontal_stretch$={false}/>
                            <fields$.Third$ title$="Third" data_path$={Records$.rowPath_$.third$} width$={35} horizontal_stretch$={false}/>
                        </Records$>
                    </TableGroup$>
                    <Inner$><NestedA$ title$="Inner one"><fields$.InnerOne$ title$="Inner field" data_path$={path_$.text$}/></NestedA$>
                        <NestedB$ title$="Inner two"><fields$.InnerTwo$ title$="Inner wide field" width$={35} data_path$={path_$.text$}/>
                            <Memos$ group$={group.vertical$} height$={16} vertical_stretch$={false} vertical_spacing$={spacing.none$}>
                                <Upper$ group$={group.vertical$}><fields$.Memo1$ title$="Top" title_location$={title.top$} data_path$={path_$.text$} multi_line$ height$={2} vertical_stretch$/></Upper$>
                                <Lower$ group$={group.vertical$}><fields$.Memo2$ title$="Bottom" title_location$={title.bottom$} data_path$={path_$.text$} multi_line$ height$={2} vertical_stretch$/></Lower$>
                            </Memos$>
                            <ScrollGroup$ group$={group.vertical$} height$={4} vertical_scroll_on_reduce_size$>
                                {["A", "B", "C", "D", "E"].map(name => {const Field$ = fields$[`Scroll${name}$`]; return <Field$ key={name} title$={name} data_path$={path_$.text$}/>})}
                            </ScrollGroup$></NestedB$></Inner$>
                </Wide$>
                <Tall$ title$="Tall">{Array.from({length:28}, (_, index$) => {
                    const Field$ = fields$[`Tall${index$}$`]
                    return <Field$ key={index$} title$={`Line ${index$ + 1}`} data_path$={path_$.text$}/>
                })}</Tall$>
                <Hidden$ title$="Optional" visible$={false}><fields$.HiddenWidth$ title$="Optional width" width$={160} horizontal_stretch$={false} data_path$={path_$.text$}/></Hidden$>
            </Pages$>
        </Form$>
    }
}
class shell extends md_form {
    // The responsive dispatch test records the real row-editor parameters at the platform boundary.
    static readonly standard_forms_$ = {sys_ui_memory_object_properties: {
        open_$: async (params: {main$: {label$: string}; before_discard_$(): boolean}) => {
            Object.assign(window, {rowDialog: {label: params.main$.label$, discard: params.before_discard_$()}})
        },
    }}
    declare parameters$: Sys_ui_form_parameters & {application_context$: ApplicationContext$}
    static spec_$: MdModelClassSpec<typeof shell> = {staticFieldValues$: () => ({code$: 63103})}
    static render_form_$(form$: FForm<typeof shell>) {
        const snapshot = form$.parameters$.application_context$.init$.capabilities
        if (snapshot) form$.capabilities$ = new LiveCapabilities$(snapshot, () => "user", async () => {throw Error("Unexpected capability refresh in layout fixture")})
        return null
    }
    open_form$(md: typeof md_form, parameters: object) {
        const opened$ = new RuntimeForm(md, parameters as never, this as unknown as RuntimeForm<any>)
        const children$ = (window as unknown as {fixtureChildForms$?: RuntimeForm<any>[]}).fixtureChildForms$
        const rerender$ = (window as unknown as {fixtureRerender$?: () => void}).fixtureRerender$
        Object.assign(window, {customRowForm: opened$})
        if (children$) {
            children$.push(opened$)
            rerender$?.()
        }
        return opened$.close_promise_$.finally(() => {
            if (children$) {
                const index$ = children$.indexOf(opened$)
                if (index$ >= 0) children$.splice(index$, 1)
                rerender$?.()
            }
        })
    }
    activate_form$() {}
    forms_removed$(forms: ReadonlySet<RuntimeForm<any>>) { Object.assign(window, {fixtureClosedForms: forms.size}) }
    async copy_system_link_$() { Object.assign(window, {fixtureLinkCopied: true}) }
}
class fixture extends md_metadata {
    static spec_$: MdModelClassSpec<typeof fixture> = {children$: () => [destination, sample_row, layout_editor, shell,
        path_fields, path_record, path_editor, note_detail, note_fields, note_group, note_record, note_editor],
        staticFieldValues$: () => ({code$: 63100})}
}

function mountFixture() {
    initMetadata(fixture)
    const scenario = new URLSearchParams(location.search).get("grid")
    const viewOnly = scenario === "view-only"
    if (scenario !== null) initMetadata(grid_metadata)
    const manager$ = new RuntimeForm(shell, {application_context$: {
        init$: {configuration_schema: "fixture", site_ref: "site", real_user_ref: "user", requested_user$: "user",
            configuration_version: 1, email: null, name: null, picture: null, real_email: null, real_name: null,
            impersonated: false, debug_auth_allowed: false, source_authoring_allowed: false, application_sites: [],
            capabilities: viewOnly ? {epoch: "1", types: {[grid_editor.code$]: TypeCapability.view}, commands: {}, system: 0} : undefined},
        authenticate_$: () => {throw Error("Unexpected authentication in layout fixture")},
        request_$: async () => {throw Error("Unexpected network call in layout fixture")},
    }})
    installUiIntentGuards$()
    if (new URLSearchParams(location.search).has("erp")) {
        initMetadata(erp_fixture)
        const form$ = new RuntimeForm(erp_editor, {}, manager$)
        Object.assign(window, {erpFixture: form$})
        const boundary$ = document.getElementById("boundary")!
        form$.layout_states_$.rect$ = {left$: 550, top$: 540, width$: 940, height$: 1050}
        rootReact.render(<FormPortal form$={form$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={2} boundary$={boundary$}/>)
        return
    }
    if (scenario === "note" || scenario === "path") {
        const params$ = new URLSearchParams(location.search)
        const editor$ = scenario === "note"
            ? new RuntimeForm(note_editor, {
                main$: note_record.adjust_value$({items$: {Text$: {
                    nested_note$: "before", title$: "before", current_data$: {nested_note$: "before"},
                }}}),
                sameName$: params$.has("same"), editTitle$: params$.has("title"), editCurrent$: params$.has("current"),
            }, manager$)
            : new RuntimeForm(path_editor, {
                main$: path_record.adjust_value$({items$: {Text$: "before", label$: "before"}}),
                exact$: params$.has("exact"),
            }, manager$)
        Object.assign(window, {pathForm: editor$})
        editor$.layout_states_$.rect$ = {left$: 480, top$: 350, width$: 540, height$: 260}
        rootReact.render(<FormPortal form$={editor$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={2}
            boundary$={document.getElementById("boundary")!}/>)
        return
    }
    if (scenario === "required" || scenario === "owner") {
        const main$ = scenario === "owner"
            ? owned_card.adjust_value$({owner$: required_card.getRef$(1), code$: "99"})
            : required_card.adjust_value$({})
        const editor$ = new RuntimeForm(sys_ui_memory_object_properties, {main$}, manager$)
        const boundary$ = document.getElementById("boundary")!
        editor$.layout_states_$.rect$ = {left$: 480, top$: 350, width$: 540, height$: 510}
        const childForms$: RuntimeForm<any>[] = []
        const renderTree$ = () => rootReact.render(<>
            <FormPortal form$={editor$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={2} boundary$={boundary$}/>
            {childForms$.map((child$, index$) => {
                child$.layout_states_$.rect$ ??= {left$: 500, top$: 350, width$: 420, height$: 280}
                return <FormPortal key={child$.form_instance_id_$} form$={child$}
                    manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={10 + index$} boundary$={boundary$}/>
            })}
        </>)
        Object.assign(window, {requiredForm: editor$, fixtureChildForms$: childForms$, fixtureRerender$: renderTree$})
        renderTree$()
        return
    }
    if (scenario === "theme-scope") {
        const themeForm$ = new RuntimeForm(theme_scope_editor, {trace: []}, manager$) as FForm<typeof theme_scope_editor>
        const boundary$ = document.getElementById("boundary")!
        const rect$ = boundary$.getBoundingClientRect()
        themeForm$.layout_states_$.rect$ = {left$: rect$.width / 2, top$: rect$.height / 2, width$: 480, height$: 300}
        Object.assign(window, {themeForm: themeForm$})
        rootReact.render(<FormPortal form$={themeForm$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={2} boundary$={boundary$}/>)
        return
    }
    if (scenario === "tree-sort") {
        const sortForm$ = new RuntimeForm(tree_sort_editor, {trace: []}, manager$) as FForm<typeof tree_sort_editor>
        const bravo$ = sortForm$.tree$.addLast({label$: "Bravo", quantity$: 20, checked$: true})
        bravo$.addChild({label$: "Bravo-Z", quantity$: 2, checked$: true})
        bravo$.addChild({label$: "Bravo-A", quantity$: 1, checked$: false})
        const alpha$ = sortForm$.tree$.addLast({label$: "alpha", quantity$: 5, checked$: false})
        alpha$.addChild({label$: "alpha-2", quantity$: 9, checked$: true})
        alpha$.addChild({label$: "alpha-1", quantity$: 3, checked$: false})
        sortForm$.tree$.addLast({label$: "Charlie", quantity$: 10, checked$: true})
        sortForm$.display_tree$.addLast({label$: "Zeta", quantity$: 30})
        sortForm$.display_tree$.addLast({label$: "Alpha", quantity$: 10})
        const boundary$ = document.getElementById("boundary")!
        const rect$ = boundary$.getBoundingClientRect()
        sortForm$.layout_states_$.rect$ = {left$: rect$.width / 2, top$: rect$.height / 2, width$: 760, height$: 620}
        Object.assign(window, {treeSortForm: sortForm$})
        rootReact.render(<FormPortal form$={sortForm$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={2} boundary$={boundary$}/>)
        return
    }
    if (scenario !== null) {
        const nested = scenario === "nested" || scenario === "dependent"
        const customRow = scenario === "custom-row"
        const staticSettings = scenario === "static-settings"
        const fillCheck = scenario === "fill-check" || (scenario === "dependent" && new URLSearchParams(location.search).has("required"))
        let acceptedCount$ = 0
        const gridForm$ = new RuntimeForm(grid_editor, {trace: [], nested, customRow, staticSettings, fillCheck,
            main$: fillCheck ? grid_editor.adjust_value$({}) : undefined,
            embedded_object_$: fillCheck ? true : undefined,
            before_accept$: fillCheck ? () => { acceptedCount$++; Object.assign(window, {fillCheckAcceptedCount: acceptedCount$}); return true } : undefined,
            write_capability_$: viewOnly ? {type$: grid_editor.code$, mask$: TypeCapability.edit} : undefined,
            window_opening_mode$: new URLSearchParams(location.search).has("whole") ? ui_enum_form_window_open_lock_mode.lock_whole_interface$ : undefined,
            mainTable: new URLSearchParams(location.search).has("main"), defaultButton: scenario === "default", checkbox: scenario === "checkbox", check_mode$: scenario === "reuse", choice_mode$: scenario === "choice",
            actionScenario: scenario && ["actions", "legacy", "hidden", "single", "choice", "reuse", "shortcuts", "dependent"].includes(scenario) ? scenario : undefined}, manager$) as FForm<typeof grid_editor>
        const rows$ = customRow ? gridForm$.custom_rows$ : nested ? gridForm$.nested_rows$ : gridForm$.rows$
        for (let i$ = 1; i$ <= (customRow ? 3 : 60); i$++) rows$.addLast({label$: "L" + i$, typed$: "T" + i$, skip$: "S" + i$, quantity$: i$, checked$: scenario === "reuse" && i$ === 3, tag$: "Tag" + i$})
        const boundary$ = document.getElementById("boundary")!
        const rect$ = boundary$.getBoundingClientRect()
        gridForm$.layout_states_$.rect$ = {left$: rect$.width / 2, top$: rect$.height / 2, width$: 640, height$: fillCheck ? 660 : 430}
        const childForms$: RuntimeForm<any>[] = []
        const renderTree$ = () => rootReact.render(<>
            <FormPortal form$={gridForm$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={2} boundary$={boundary$}/>
            {childForms$.map((child$, index$) => {
                child$.layout_states_$.rect$ ??= {left$: rect$.width / 2 + 20, top$: rect$.height / 2 + 20, width$: 420, height$: 280}
                return <FormPortal key={child$.form_instance_id_$} form$={child$} manager$={manager$ as FForm<typeof shell>} visible$ zIndex$={10 + index$} boundary$={boundary$}/>
            })}
        </>)
        Object.assign(window, {gridForm: gridForm$, fixtureChildForms$: childForms$, fixtureRerender$: renderTree$})
        renderTree$()
        return
    }
    const modal = new URLSearchParams(window.location.search).has("modal")
    const editor$ = new RuntimeForm(layout_editor, modal ? {owner$: manager$, window_opening_mode$: ui_enum_form_window_open_lock_mode.lock_owner$} : {}, manager$)
    const boundary$ = document.getElementById("boundary")!
    const area$ = boundary$.getBoundingClientRect()
    editor$.layout_states_$.rect$ = {left$: area$.left + area$.width/2, top$: area$.top + area$.height/2, width$: 0, height$: 0}
    const showWindow = (visible$: boolean) => rootReact.render(
        <FormPortal form$={editor$} manager$={manager$ as FForm<typeof shell>} visible$={visible$} zIndex$={2} boundary$={boundary$}/>)
    showWindow(true)
    if (new URLSearchParams(location.search).has("sizing")) {
        Object.assign(window, {sizingForm: editor$})
        return
    }
    const cover = (name: string): HTMLElement => editor$.items$[name]?.coverRef$?.current as HTMLElement
    const input = (name: string): HTMLElement => editor$.items$[name]?.elementRef$?.current as HTMLElement
    const windowElement = () => editor$.layout_states_$.element$!
    const rect = (element: Element) => element.getBoundingClientRect()
    const tab = (name: string) => [...windowElement().querySelectorAll<HTMLButtonElement>("[role=tab]")].find(el => el.textContent === name)!
    function measure() {
        const {x, y, width, height} = rect(windowElement())
        const elastic = rect(cover("Elastic$")), fixed = rect(cover("Fixed$"))
        const content = cover("Column$").lastElementChild!
        const custom = cover("Custom$"), row = cover("Row$").lastElementChild!
        const adaptiveFields = ["One", "Two", "Three"].map(name => rect(cover(name)))
        const nested = tab("Inner two"), wide = cover("Wide$"), table = cover("Records$")
        const grid = table.querySelector("table")!
        const viewport = grid.parentElement!
        const naturalHeight = parseFloat(table.style.getPropertyValue("--table-preferred-height"))
        const tall = cover("Tall$").firstElementChild!
        const memo1 = rect(input("Memo1$")), memo2 = rect(input("Memo2$"))
        const caption = (name: string) => {
            const range = document.createRange()
            range.selectNodeContents(cover(name).firstElementChild!)
            return range.getBoundingClientRect()
        }
        const scrollGroup = cover("ScrollGroup$").lastElementChild!
        const guard = [uiElementAccessible$(nested), uiTargetAccessible$(nested), wide.inert, getComputedStyle(wide).pointerEvents]
        if (wide.inert) nested.focus()
        guard.push(document.activeElement === nested)
        return {x, y, width, height, tableWidth: Number(grid.dataset.layoutPreferred),
            preferredTableHeight: naturalHeight, visibleTableHeight: rect(viewport).height,
            labelled: ["Narrow", "Wide", "Tall", "Inner one", "Inner two"].every(name => {
                const button = tab(name), panel = document.getElementById(button.getAttribute("aria-controls")!)
                return panel?.getAttribute("aria-labelledby") === button.id
            }),
            elasticWidth: elastic.width, fixedWidth: fixed.width, elasticRightGap: rect(content).right - elastic.right, fixedInput: rect(input("Fixed$")).width,
            tallHeight: tall.scrollHeight, tableScroll: viewport.scrollWidth > viewport.clientWidth, tallScroll: tall.scrollHeight > tall.clientHeight,
            rightAligned: Math.abs(rect(cover("AtRight$")).right - rect(cover("Edge$")).right) < 1,
            implicitReference: Math.abs(rect(cover("ReferenceGroup$")).width - rect(content).width) < 2,
            scrollGroup: scrollGroup.scrollHeight > scrollGroup.clientHeight && getComputedStyle(scrollGroup).overflowY === "auto" && getComputedStyle(content).overflowY === "visible",
            autoParent: Math.abs(rect(cover("AutoParent$")).width - rect(content).width) < 2,
            sharedHeight: Math.abs(memo1.height-memo2.height) < 2 && memo1.height > 60,
            memoCaptionGaps: [memo1.top - caption("Memo1$").bottom, caption("Memo2$").top - memo2.bottom],
            guard, optional: !!cover("Hidden$"), collapsed: cover("Collapsed$").firstElementChild?.getAttribute("aria-expanded") === "false",
            captions: Math.abs(rect(input("Elastic$")).left - rect(input("Long$")).left) < 2,
            gaps: {vertical: fixed.top - elastic.bottom, horizontal: adaptiveFields[1].left - adaptiveFields[0].right,
                none: rect(cover("Lower$")).top - rect(cover("Upper$")).bottom, custom: getComputedStyle(custom).gap},
            custom: custom.className === "authored-layout" && !custom.hasAttribute("style") && getComputedStyle(custom).display === "grid" && custom.childElementCount === 1,
            row: getComputedStyle(row).columnGap === "10px" && rect(cover("ElasticGroup$")).width > rect(cover("RigidGroup$")).width &&
                rect(cover("ElasticGroup$")).top === rect(cover("RigidGroup$")).top,
            adaptive: adaptiveFields.every(field => Math.abs(field.top - adaptiveFields[0].top) < 1),
        }
    }
    let openingFrame: number[] | undefined
    function captureOpening() {
        const el = windowElement()
        if (!el) return requestAnimationFrame(captureOpening)
        const {x, y, width, height} = rect(el)
        openingFrame = [x, y, width, height]
    }
    requestAnimationFrame(captureOpening)
    const form$ = editor$ as FForm<typeof layout_editor>
    const generated$ = form$.createMaterializedItems_$(sys_ui_f_field_input).Generated$
    Object.assign(window, {layoutProbe: {
        opening: () => openingFrame,
        showWindow,
        isLocked: () => editor$.parameters$.window_opening_mode$ === ui_enum_form_window_open_lock_mode.lock_owner$ && windowElement().previousElementSibling?.getBoundingClientRect().width === boundary$.clientWidth,
        leafStretch: (enabled: boolean) => {editor$.items$.AutoLeaf$.horizontal_stretch$ = enabled},
        dynamic: (kind: "reference" | "text" | "wide" | null) => {
            if (kind) {
                generated$.data_path$ = kind === "reference" ? form$.path_$.target$ : form$.path_$.text$
                generated$.title$ = "Added after opening"
                generated$.width$ = kind === "wide" ? 145 : 0
                generated$.horizontal_stretch$ = kind === "wide" ? false : null
            }
            generated$.parent$ = kind ? editor$.items$.Dynamic$ : undefined
            editor$.items$.Dynamic$.update_$()
        },
        enableAction: (enabled: boolean) => {editor$.items$.Inspect$.enabled$ = enabled},
        popup: () => cover("Popup$").querySelector("button")!.click(),
        popupOpen: () => cover("Popup$").querySelector("[popover]")!.matches(":popover-open"),
        inactivePoint: () => {const pos = rect(tab("Inner two")); return [pos.x+pos.width/2, pos.y+pos.height/2]},
        measure, cover,
        select: (name: string) => tab(name).click(),
        limitInnerTabs: (width: string) => {tab("Inner one").closest<HTMLElement>("[role=tablist]")!.parentElement!.style.maxWidth = width},
        openInnerMenu: () => editor$.items$.Inner$.interaction_$.open_all_tabs_$(new AbortController().signal),
        innerMenuVisible: () => !!document.querySelector('[role="menu"]'),
        switchFromCode: () => {editor$.items$.Pages$.current_page$ = editor$.items$.Tall$},
        active: (name: string) => tab(name)?.getAttribute("aria-selected") === "true",
        focusFirst: () => input("Elastic$").focus(),
        focusIsHidden: () => !!document.activeElement?.closest("[inert], [aria-hidden=true]"),
        collapse: () => cover("Collapsed$").querySelector("button")!.click(),
        resizeCorner: () => {const pos = rect(windowElement().lastElementChild!); return [pos.x+pos.width/2, pos.y+pos.height/2]},
        reveal: (visible$: boolean) => {editor$.items$.Hidden$.visible$ = visible$},
    }})
}

mountFixture()
