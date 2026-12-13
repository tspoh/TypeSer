import {md_form, sys_include_in_interface} from "typeser";
import type {BL, MdModelClassSpec, MU, RU, SpecChildren, SpecCommands, SpecFields, SpecStatic, SpecStaticValues, SpecTypes, SpecValues, U} from "typeser/types";
import type {FForm, Sys_ui_event} from "typeser/ui";
import {app_site, demo_attachment, demo_attachment_owner, demo_doc_valuation_input, demo_doc_valuation_result, demo_stock_write_off, demo_stock_write_off_line, trigger} from "../md";
import type {Sys_ui_form_parameters} from "src/platform/ui/model/ui-forms";
import {sys_ui_f_field_input, sys_ui_f_field_label, sys_ui_f_group_command_bar, sys_ui_f_group_page, sys_ui_f_group_pages, sys_ui_f_group_usual, sys_ui_f_table_view} from "typeser/ui-items";
import {Decoration} from "typeser/ui/decoration";
import {ui_enum_column_edit_mode} from "typeser/ui-enums";
import {isEmptyRef$} from "typeser/ref";

import {attachmentFilesTab$} from "../shared-ui/attachments";
import {formatUsd$, isReadOnlySession$} from "../shared-ui/commerce-format";
import {createSkuLoader$, watchValuation$, lineCountCaption$, showWarehouseSeriesPrefix$, SkuDetail} from "../shared-ui/stock-document-ui";
import styles from "../shared-ui/work-features.module.css";

// auto code here:
/*<<MD*/
export type Form = typeof demo_stock_write_off$form_object
export class demo_stock_write_off$form_object extends md_form {
    static readonly owner$: typeof demo_stock_write_off
    declare static readonly render_form_$: typeof FormJSX
    static spec_$: any = {
        static$: () => ({owner$: demo_stock_write_off, render_form_$: FormJSX} as const satisfies SpecStatic<Form>),
        staticFieldValues$: () => ({include_in_interface$: sys_include_in_interface.no$, sites$: [app_site.app$], main_object_form$: true, code$: 3573, description$: "Stock write-off"} as const satisfies SpecStaticValues<Form>),
    } as const satisfies MdModelClassSpec<Form>
}
/*MD>>*/

// custom code here:
export interface demo_stock_write_off$form_object extends demo_stock_write_off {
    parameters$: Sys_ui_form_parameters & {main$: demo_stock_write_off}
}

function FormJSX(form$: FForm<Form>) {
    const loadSku$ = createSkuLoader$()
    const {Form$, path_$, use$, createMaterializedItems_$} = form$
    const {Commands$, LineCommands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Number$, Date$, Warehouse$, Comment$, Sku$, Category$, Quantity$, Unit$, Code$} = createMaterializedItems_$(sys_ui_f_field_input)
    const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
    const {Pages$} = createMaterializedItems_$(sys_ui_f_group_pages)
    const {Items$} = createMaterializedItems_$(sys_ui_f_group_page)
    const {Header$} = createMaterializedItems_$(sys_ui_f_group_usual)
    const {Message$, Prefix$, Summary$, ValuationLines$} = createMaterializedItems_$(Decoration)
    const {LineGuide$} = createMaterializedItems_$(sys_ui_f_field_label)

    const readOnly$ = isReadOnlySession$(form$, demo_stock_write_off)
    const originalWarehouse$ = form$.warehouse$
    let valuation$: demo_doc_valuation_result | undefined

    Message$.visible$ = false
    Prefix$.visible$ = false
    ValuationLines$.visible$ = false

    const updateSummary$ = () => {
        const countText$ = lineCountCaption$([...form$.lines$].length)
        Sku$.footer_text$ = countText$
        const parts$: string[] = [countText$]
        if (valuation$?.visible$ && form$.posted$) {
            parts$.push("Written off " + formatUsd$(valuation$.total_cost$))
        }
        Summary$.title$ = parts$.join(" · ")
        if (valuation$?.visible$ && form$.posted$ && valuation$.lines$.firstRow) {
            const docRows$ = [...form$.lines$]
            const breakdown$: string[] = []
            for (const v$ of valuation$.lines$) {
                const src$ = docRows$[v$.line_no$ - 1]
                const tag$ = src$ && !isEmptyRef$(src$.expense_category$)
                    ? `Line ${v$.line_no$} (${src$.expense_category$.description$})`
                    : `Line ${v$.line_no$}`
                if (v$.cost$ > 0) breakdown$.push(`${tag$}: ${formatUsd$(v$.cost$)}`)
            }
            ValuationLines$.title$ = breakdown$.join("  |  ")
            ValuationLines$.visible$ = breakdown$.length > 0
        } else {
            ValuationLines$.title$ = ""
            ValuationLines$.visible$ = false
        }
    }

    const loadValuation$ = watchValuation$(form$, trigger.demo_stock_document_valuation$, demo_doc_valuation_input, result$ => {
        valuation$ = result$
        updateSummary$()
    })

    const refreshPrefix$ = () => showWarehouseSeriesPrefix$(form$, originalWarehouse$, "WO-", Prefix$, Message$)
    void refreshPrefix$()
    updateSummary$()
    loadValuation$()

    use$(path_$.warehouse$)(() => {
        Message$.title$ = ""
        Message$.visible$ = false
        void refreshPrefix$()
    })
    use$(path_$.lines$.ver)(() => { updateSummary$() })
    use$(path_$.ref$, path_$.posted$, path_$.version$)(() => { loadValuation$() })

    return <Form$ auto_fill_check$>
        <Commands$/>
        <Header$ class_name$={styles.documentHeader} show_title$={false}>
            <Number$ title$="Document number" data_path$={path_$.code$} width$={16}/>
            <Date$ default_item$ data_path$={path_$.date$} width$={24}/>
            <Warehouse$ title$="Warehouse" data_path$={path_$.warehouse$} auto_mark_incomplete$/>
        </Header$>
        <Prefix$ visible$={Prefix$.visible$}/>
        <Summary$/>
        <ValuationLines$ visible$={ValuationLines$.visible$}/>
        <Pages$ class_name$={styles.documentLines} vertical_stretch$ horizontal_stretch$><Items$ title$="Lines" vertical_stretch$ horizontal_stretch$>
            <LineCommands$ command_source$={Lines$}/>
            <Message$ visible$={Message$.visible$}/>
            <Lines$ use_alternation_row_color$ data_path$={path_$.lines$} vertical_stretch$ horizontal_stretch$ footer$>
                <Sku$ title$="SKU" data_path$={Lines$.rowPath_$.sku$} width$={18} horizontal_stretch$ edit_mode$={ui_enum_column_edit_mode.directly$} footer_text$={Sku$.footer_text$}/>
                <Category$ title$="Expense category" data_path$={Lines$.rowPath_$.expense_category$} width$={20} horizontal_stretch$ edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Quantity$ title$="Quantity" data_path$={Lines$.rowPath_$.quantity$} width$={10} edit_mode$={ui_enum_column_edit_mode.directly$}/>
                <Unit$ title$="Unit" data_path$={Lines$.rowPath_$.sku$.uom$} width$={10} read_only$ custom_table_cell$={(use$, row$: demo_stock_write_off_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code={false}/>}/>
                <Code$ title$="SKU code" data_path$={Lines$.rowPath_$.sku$.code$} width$={9} read_only$ custom_table_cell$={(use$, row$: demo_stock_write_off_line) => <SkuDetail refValue={use$(row$.sku$)[0]} load={loadSku$} code/>}/>
            </Lines$>
            {!readOnly$ && <LineGuide$ markdown$ title$="**Stock write-off.** Select an SKU, an **Expense category**, and a positive quantity. Posting writes off inventory at the warehouse's moving-average cost into operating expenses."/>}
        </Items$>{attachmentFilesTab$(form$, demo_attachment, demo_attachment_owner)}</Pages$>
        <Comment$ title$="Comment" data_path$={path_$.comment$} horizontal_stretch$ auto_max_width$={false}/>
    </Form$>
}
