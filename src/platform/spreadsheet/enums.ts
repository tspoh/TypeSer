import {registerType, sys_enum} from "src/platform/metadata/metadata"
import type {MdModelClassSpec, SpecValues} from "src/platform/types/types"

export class sys_spreadsheet_border_style extends sys_enum {
    declare static readonly none$: sys_spreadsheet_border_style
    declare static readonly thin$: sys_spreadsheet_border_style
    declare static readonly medium$: sys_spreadsheet_border_style
    declare static readonly thick$: sys_spreadsheet_border_style
    declare static readonly dashed$: sys_spreadsheet_border_style
    declare static readonly dotted$: sys_spreadsheet_border_style
    declare static readonly double$: sys_spreadsheet_border_style
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            none$: {id$: 1, description$: "none"},
            thin$: {id$: 2, description$: "thin"},
            medium$: {id$: 3, description$: "medium"},
            thick$: {id$: 4, description$: "thick"},
            dashed$: {id$: 5, description$: "dashed"},
            dotted$: {id$: 6, description$: "dotted"},
            double$: {id$: 7, description$: "double"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_border_style>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_border_style>)
}

export class sys_spreadsheet_h_align extends sys_enum {
    declare static readonly auto$: sys_spreadsheet_h_align
    declare static readonly left$: sys_spreadsheet_h_align
    declare static readonly center$: sys_spreadsheet_h_align
    declare static readonly right$: sys_spreadsheet_h_align
    declare static readonly justify$: sys_spreadsheet_h_align
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            auto$: {id$: 1, description$: "auto"},
            left$: {id$: 2, description$: "left"},
            center$: {id$: 3, description$: "center"},
            right$: {id$: 4, description$: "right"},
            justify$: {id$: 5, description$: "justify"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_h_align>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_h_align>)
}

export class sys_spreadsheet_v_align extends sys_enum {
    declare static readonly top$: sys_spreadsheet_v_align
    declare static readonly center$: sys_spreadsheet_v_align
    declare static readonly bottom$: sys_spreadsheet_v_align
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            top$: {id$: 1, description$: "top"},
            center$: {id$: 2, description$: "center"},
            bottom$: {id$: 3, description$: "bottom"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_v_align>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_v_align>)
}

export class sys_spreadsheet_text_placement extends sys_enum {
    declare static readonly cut$: sys_spreadsheet_text_placement
    declare static readonly auto$: sys_spreadsheet_text_placement
    declare static readonly wrap$: sys_spreadsheet_text_placement
    declare static readonly clip$: sys_spreadsheet_text_placement
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            cut$: {id$: 1, description$: "cut"},
            auto$: {id$: 2, description$: "auto"},
            wrap$: {id$: 3, description$: "wrap"},
            clip$: {id$: 4, description$: "clip"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_text_placement>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_text_placement>)
}

export class sys_spreadsheet_fill_type extends sys_enum {
    declare static readonly text$: sys_spreadsheet_fill_type
    declare static readonly parameter$: sys_spreadsheet_fill_type
    declare static readonly template$: sys_spreadsheet_fill_type
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            text$: {id$: 1, description$: "text"},
            parameter$: {id$: 2, description$: "parameter"},
            template$: {id$: 3, description$: "template"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_fill_type>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_fill_type>)
}

export class sys_spreadsheet_area_kind extends sys_enum {
    declare static readonly rows$: sys_spreadsheet_area_kind
    declare static readonly columns$: sys_spreadsheet_area_kind
    declare static readonly rectangle$: sys_spreadsheet_area_kind
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            rows$: {id$: 1, description$: "rows"},
            columns$: {id$: 2, description$: "columns"},
            rectangle$: {id$: 3, description$: "rectangle"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_area_kind>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_area_kind>)
}

export class sys_spreadsheet_drawing_kind extends sys_enum {
    declare static readonly picture$: sys_spreadsheet_drawing_kind
    declare static readonly qr$: sys_spreadsheet_drawing_kind
    declare static readonly barcode$: sys_spreadsheet_drawing_kind
    declare static readonly line$: sys_spreadsheet_drawing_kind
    declare static readonly rectangle$: sys_spreadsheet_drawing_kind
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            picture$: {id$: 1, description$: "picture"},
            qr$: {id$: 2, description$: "qr"},
            barcode$: {id$: 3, description$: "barcode"},
            line$: {id$: 4, description$: "line"},
            rectangle$: {id$: 5, description$: "rectangle"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_drawing_kind>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_drawing_kind>)
}

// A standalone spreadsheet may use page settings before an application initializes metadata.
function standaloneEnumValues$(type$: typeof sys_enum) {
    for (const key$ of Object.keys(type$.spec_$.values$())) {
        let value$: sys_enum | undefined
        Object.defineProperty(type$, key$, {configurable: true, get: () => value$ ??= new type$()})
    }
}

export class sys_spreadsheet_paper_size extends sys_enum {
    declare static readonly a4$: sys_spreadsheet_paper_size
    declare static readonly letter$: sys_spreadsheet_paper_size
    declare static readonly a5$: sys_spreadsheet_paper_size
    declare static readonly receipt_80mm$: sys_spreadsheet_paper_size
    declare static readonly custom$: sys_spreadsheet_paper_size
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            a4$: {id$: 1, description$: "a4"},
            letter$: {id$: 2, description$: "letter"},
            a5$: {id$: 3, description$: "a5"},
            receipt_80mm$: {id$: 4, description$: "receipt_80mm"},
            custom$: {id$: 5, description$: "custom"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_paper_size>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_paper_size>)
    static { standaloneEnumValues$(this) }
}

export class sys_spreadsheet_orientation extends sys_enum {
    declare static readonly portrait$: sys_spreadsheet_orientation
    declare static readonly landscape$: sys_spreadsheet_orientation
    static spec_$ = /* @__PURE__ */ registerType(this, {
        values$: () => ({
            portrait$: {id$: 1, description$: "portrait"},
            landscape$: {id$: 2, description$: "landscape"}
        } as const satisfies SpecValues<typeof sys_spreadsheet_orientation>)
    } as const satisfies MdModelClassSpec<typeof sys_spreadsheet_orientation>)
    static { standaloneEnumValues$(this) }
}
