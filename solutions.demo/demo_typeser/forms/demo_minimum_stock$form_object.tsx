import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_attachment, demo_attachment_owner, demo_minimum_stock, demo_minimum_stock_line} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view} from "typeser/ui-items";
import {Decoration} from "typeser/ui/decoration";
import {ui_enum_column_edit_mode} from "typeser/ui-enums";

import {attachmentFilesTab$} from "../shared-ui/attachments";
import {isReadOnlySession$} from "../shared-ui/commerce-format";
import {createSkuLoader$, lineCountCaption$, showWarehouseSeriesPrefix$, SkuDetail} from "../shared-ui/stock-document-ui";
import styles from "../shared-ui/work-features.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_minimum_stock$form_object
export class demo_minimum_stock$form_object extends md_form {
    static readonly owner$: typeof demo_minimum_stock
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_minimum_stock, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_object_form$: true, code$: 3575, description$: "Minimum stock level"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_minimum_stock$form_object extends demo_minimum_stock {
    parameters$: Sys_ui_form_parameters & {main$: demo_minimum_stock}
}

function FormJSX(form$: FForm<Form>) {
    const loadSku$ = createSkuLoader$()
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$, LineCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Number$, Date$, Warehouse$, Comment$, Sku$, Minimum$, Unit$, Code$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {Items$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Header$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Message$, Prefix$, Summary$} = createMaterializedItems_$(Decoration)
    const {LineGuide$} = createMaterializedItems_$(sys_ui_f_field_label)

    const readOnly$ = isReadOnlySession$(form$, demo_minimum_stock)
    const originalWarehouse$ = form$.warehouse$

    Message$.visible$ = false
    Prefix$.visible$ = false

    const updateSummary$ = () => {
        const countText$ = lineCountCaption$([...form$.lines$].length)
        Sku$.footer_text$ = countText$
        Summary$.title$ = countText$
    }

    const refreshPrefix$ = () => showWarehouseSeriesPrefix$(form$, originalWarehouse$, "MN-", Prefix$, Message$)
    void refreshPrefix$()
    updateSummary$()

    use$(path_$.warehouse$)(() => {
        Message$.title$ = ""
        Message$.visible$ = false
        void refreshPrefix$()
    })
    use$(path_$.lines$.ver)(() => { updateSummary$() })

    return <Form$ auto_fill_check$>
        <Commands$/>
        <Header$ class_name$={styles.documentHeader} show_title$={false}>
            <Number$ title$="Document number" data_path$={path_$.code$} width$={16}/>
            <Date$ default_item$ data_path$={path_$.date$} width$={24}/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$} auto_mark_incomplete$/>
        </Header$>
        <Prefix$ visible$={Prefix$.visible$}/>
        <Summary$/>
        <Pages$ class_name$={styles.documentLines} vertical_stretch$ horizontal_stretch$><Items$ title$="Lines" vertical_stretch$ horizontal_stretch$>
            <LineCommands$ command_source$={Lines$}/>
            <Message$ visible$={Message$.visible$}/>
            <Lines$ use_alternation_row_color$ data_path$={path_$.lines$} vertical_stretch$ horizontal_stretch$ footer$>
                <Sku$ title$="SKU" data_path$={Lines$.rowPath_$.sku$} width$={20} horizontal_stretch$ edit_mode$={ui_enum_column_edit_mode.directly$} footer_text$={Sku$.footer_text$}/>
                <Minimum$ title$="Minimum stock" data_path$={Lines$.rowPath_$.minimum$} width$={13} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Unit$ title$="Unit" data_path$={Lines$.rowPath_$.sku$.uom$} width$={10} read_only$ custom_table_cell$={(use$, row$: demo_minimum_stock_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code={false}/>}/>
                <Code$ title$="SKU code" data_path$={Lines$.rowPath_$.sku$.code$} width$={9} read_only$ custom_table_cell$={(use$, row$: demo_minimum_stock_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code/>}/>
            </Lines$>
            {!readOnly$ && <LineGuide$ markdown$ title$="**Minimum stock levels.** Enter each SKU once and its minimum stock threshold for the selected warehouse. Posting updates minimum thresholds without affecting stock or inventory cost."/>}
        </Items$>{attachmentFilesTab$(form$, demo_attachment, demo_attachment_owner)}</Pages$>
        <Comment$ title$="Comment" data_path$={path_$.comment$} horizontal_stretch$ auto_max_width$={false}/>
    </Form$>
}
