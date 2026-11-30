import {sys_spreadsheet_orientation,sys_spreadsheet_paper_size} from "./enums"
import type {Page,View} from "./schema"

/** Application-facing properties use platform enums. The stored model stays plain JSON. */
export class SpreadsheetPageSettings {
    constructor(private readonly page:Page){}
    get orientation$(){return this.page.orientation==='portrait'?sys_spreadsheet_orientation.portrait$:sys_spreadsheet_orientation.landscape$}
    set orientation$(value:sys_spreadsheet_orientation){
        if(value===sys_spreadsheet_orientation.portrait$)this.page.orientation='portrait'
        else if(value===sys_spreadsheet_orientation.landscape$)this.page.orientation='landscape'
        else throw Error('Unknown orientation')
    }
    get paper_size$(): sys_spreadsheet_paper_size {
        switch (this.page.paper_size) {
            case "a4": return sys_spreadsheet_paper_size.a4$
            case "a5": return sys_spreadsheet_paper_size.a5$
            case "letter": return sys_spreadsheet_paper_size.letter$
            case "receipt_80mm": return sys_spreadsheet_paper_size.receipt_80mm$
            case "custom": return sys_spreadsheet_paper_size.custom$
        }
    }
    set paper_size$(value: sys_spreadsheet_paper_size) {
        switch (value) {
            case sys_spreadsheet_paper_size.a4$: this.page.paper_size = "a4"; return
            case sys_spreadsheet_paper_size.a5$: this.page.paper_size = "a5"; return
            case sys_spreadsheet_paper_size.letter$: this.page.paper_size = "letter"; return
            case sys_spreadsheet_paper_size.receipt_80mm$: this.page.paper_size = "receipt_80mm"; return
            case sys_spreadsheet_paper_size.custom$: this.page.paper_size = "custom"; return
            default: throw Error("Unknown paper size")
        }
    }
    get fit_to_page$(){return this.page.fit_to_page}
    set fit_to_page$(value:Page['fit_to_page']){this.page.fit_to_page=value}
    get fit_to_pages_wide$(){return this.page.fit_to_pages_wide}
    set fit_to_pages_wide$(value:Page['fit_to_pages_wide']){this.page.fit_to_pages_wide=value}
    get fit_to_pages_tall$(){return this.page.fit_to_pages_tall}
    set fit_to_pages_tall$(value:Page['fit_to_pages_tall']){this.page.fit_to_pages_tall=value}
    get scale_percent$(){return this.page.scale_percent}
    set scale_percent$(value:Page['scale_percent']){this.page.scale_percent=value}
    get repeat_rows$(){return this.page.repeat_rows}
    set repeat_rows$(value:Page['repeat_rows']){this.page.repeat_rows=value}
    get repeat_columns$(){return this.page.repeat_columns}
    set repeat_columns$(value:Page['repeat_columns']){this.page.repeat_columns=value}
    get margins_mm$(){return this.page.margins_mm}
    set margins_mm$(value:Page['margins_mm']){this.page.margins_mm=value}
    get header$(){return this.page.header}
    set header$(value:Page['header']){this.page.header=value}
    get footer$(){return this.page.footer}
    set footer$(value:Page['footer']){this.page.footer=value}
    get copies$(){return this.page.copies}
    set copies$(value:Page['copies']){this.page.copies=value}
    get black_and_white$(){return this.page.black_and_white}
    set black_and_white$(value:Page['black_and_white']){this.page.black_and_white=value}
    get custom_width_mm$(){return this.page.custom_width_mm}
    set custom_width_mm$(value:Page['custom_width_mm']){this.page.custom_width_mm=value}
    get custom_height_mm$(){return this.page.custom_height_mm}
    set custom_height_mm$(value:Page['custom_height_mm']){this.page.custom_height_mm=value}
}
export class SpreadsheetViewSettings {
    constructor(private readonly view:View){}
    get fixed_top_rows$(){return this.view.fixed_top_rows}
    set fixed_top_rows$(value:View['fixed_top_rows']){this.view.fixed_top_rows=value}
    get fixed_left_cols$(){return this.view.fixed_left_cols}
    set fixed_left_cols$(value:View['fixed_left_cols']){this.view.fixed_left_cols=value}
    get show_groups$(){return this.view.show_groups}
    set show_groups$(value:View['show_groups']){this.view.show_groups=value}
    get show_grid$(){return this.view.show_grid}
    set show_grid$(value:View['show_grid']){this.view.show_grid=value}
    get show_headers$(){return this.view.show_headers}
    set show_headers$(value:View['show_headers']){this.view.show_headers=value}
    get read_only$(){return this.view.read_only}
    set read_only$(value:View['read_only']){this.view.read_only=value}
}
