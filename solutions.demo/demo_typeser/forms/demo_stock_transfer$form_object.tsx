import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_attachment, demo_attachment_owner, demo_doc_valuation_input, demo_stock_transfer, demo_stock_transfer_line, trigger} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_field, sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view} from "typeser/ui-items";
import {Decoration} from "typeser/ui/decoration";
import {ui_enum_column_edit_mode} from "typeser/ui-enums";

import {attachmentFilesTab$} from "../shared-ui/attachments";
import {formatUsd$, isReadOnlySession$} from "../shared-ui/commerce-format";
import {createSkuLoader$, watchValuation$, showLineValuation$, lineCountCaption$, SkuDetail} from "../shared-ui/stock-document-ui";
import styles from "../shared-ui/work-features.module.css";
import type {Ref} from "typeser/ref";

// auto code here:
/*<<MD*/
export type Form = typeof demo_stock_transfer$form_object
export class demo_stock_transfer$form_object extends md_form {
    static readonly owner$: typeof demo_stock_transfer
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_stock_transfer, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_object_form$: true, code$: 3572, description$: "Stock transfer"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_stock_transfer$form_object extends demo_stock_transfer {
    parameters$: Sys_ui_form_parameters & {main$: demo_stock_transfer}
}

function FormJSX(form$: FForm<Form>) {
    const loadSku$ = createSkuLoader$()
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$, LineCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Number$, Date$, Warehouse$, Destination$, Comment$, Sku$, Quantity$, Unit$, Code$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Valuation$} = createMaterializedItems_$(sys_ui_f_field)
    const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {Items$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Header$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Prefix$} = createMaterializedItems_$(Decoration)
    const {LineGuide$} = createMaterializedItems_$(sys_ui_f_field_label)

    const readOnly$ = isReadOnlySession$(form$, demo_stock_transfer)

    const syncPrefix$ = () => {
        Prefix$.title$ = form$.code$ ? "" : "Number series: TBW"
        Prefix$.visible$ = !form$.code$
    }
    syncPrefix$()

    const updateSummary$ = () => {
        Sku$.footer_text$ = lineCountCaption$([...form$.lines$].length)
    }

    const loadValuation$ = watchValuation$(form$, trigger.demo_stock_document_valuation$, demo_doc_valuation_input, result$ => {
        showLineValuation$(Valuation$, form$.lines$, result$,
            v$ => v$.cost$ > 0 ? formatUsd$(v$.cost$) : "",
            totals$ => formatUsd$(totals$.total_cost$))
    })

    updateSummary$()
    loadValuation$()

    use$(path_$.lines$.ver)(() => { updateSummary$() })
    use$(path_$.ref$, path_$.posted$, path_$.version$)(() => {
        syncPrefix$()
        loadValuation$()
    })

    return <Form$ auto_fill_check$>
        <Commands$/>
        <Header$ class_name$={styles.documentHeader} show_title$={false}>
            <Number$ title$="Document number" data_path$={path_$.code$} width$={16}/>
            <Date$ default_item$ data_path$={path_$.date$} width$={24}/>
            <Warehouse$ title$="From warehouse" data_path$={path_$.warehouse$} auto_mark_incomplete$/>
            <Destination$ title$="To warehouse" data_path$={path_$.destination$} auto_mark_incomplete$/>
        </Header$>
        <Prefix$ visible$={Prefix$.visible$}/>
        <Pages$ class_name$={styles.documentLines} vertical_stretch$ horizontal_stretch$><Items$ title$="Lines" vertical_stretch$ horizontal_stretch$>
            <LineCommands$ command_source$={Lines$}/>
            <Lines$ use_alternation_row_color$ data_path$={path_$.lines$} vertical_stretch$ horizontal_stretch$ footer$>
                <Sku$ title$="SKU" data_path$={Lines$.rowPath_$.sku$} width$={20} horizontal_stretch$ edit_mode$={ui_enum_column_edit_mode.directly$} footer_text$={Sku$.footer_text$}/>
                <Quantity$ title$="Quantity" data_path$={Lines$.rowPath_$.quantity$} width$={11} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Unit$ title$="Unit" data_path$={Lines$.rowPath_$.sku$.uom$} width$={10} read_only$ custom_table_cell$={(use$, row$: demo_stock_transfer_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code={false}/>}/>
                <Code$ title$="SKU code" data_path$={Lines$.rowPath_$.sku$.code$} width$={9} read_only$ custom_table_cell$={(use$, row$: demo_stock_transfer_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code/>}/>
                <Valuation$ title$="Transferred cost" width$={18} read_only$ visible$={Valuation$.visible$}
                    custom_table_cell$={Valuation$.custom_table_cell$} footer_text$={Valuation$.footer_text$}/>
            </Lines$>
            {!readOnly$ && <LineGuide$ markdown$ title$="**Stock transfer.** Select source and destination warehouses and enter quantities. Posting transfers both stock quantity and moving-average cost between warehouses."/>}
        </Items$>{attachmentFilesTab$(form$, demo_attachment, demo_attachment_owner)}</Pages$>
        <Comment$ title$="Comment" data_path$={path_$.comment$} horizontal_stretch$ auto_max_width$={false}/>
    </Form$>
}
