# Spreadsheet documents and printing

In the Warehouse demo, open **Goods receipts**, select a saved receipt and choose **Print → Goods receipt note**. Its header, item table and signature block use different column widths. Double-click an item in the preview to open its SKU card. Check several rows in a journal to print one document per tab. **Print** sends the whole packet to the browser in selection order, with each document starting on a fresh page. The general warehouse journal also accepts a selection containing different document kinds.

## Author a template

Store a UTF-8 `.tsdoc.json` file in your configuration’s `templates/` directory and register an `md_template` in the configuration or an object's children. Set `sites$` to the sites that use it. The configurator displays the template with its section names, local column widths in millimetres and substitution points. Save to TS creates a starting file for a newly added template. Save Sites projects registered templates to their selected sites. The demo has five document templates and a shared template for stock balances. [Receipt template](../solutions.demo/demo_typeser/templates/demo_stock_document$receipt.tsdoc.json) · [Metadata declaration](../solutions.demo/demo_typeser/md.tsx)

Save to TS writes typed template getters for the configuration and for each object that owns a template. If an existing standalone application imports its canonical `md.tsx`, run Save to TS once after upgrading from a generator that produced these getters only for sites. The generated getters keep template references valid in a minified build.

Each section owns its rows and column widths. Coordinates start at 1. A whole-cell parameter keeps its raw value for arithmetic and export. A template string substitutes values into text. Use `[[` to print a literal opening bracket.

```json
{
  "schema_version": 1,
  "kind": "template",
  "styles": {
    "cell": {"border": {"bottom": "thin"}},
    "quantity": {"extends": "cell", "h_align": "right", "format": {"decimals": 3}}
  },
  "sections": {
    "Header": {
      "col_widths_mm": [80],
      "rows": [{"cells": [{"c": 1, "contains_value": "template", "text": "Stock at [warehouse]"}]}]
    },
    "Row": {
      "col_widths_mm": [55, 25],
      "col_areas": {"Quantity": [2, 2]},
      "rows": [{"cells": [
        {"c": 1, "style": "cell", "contains_value": "parameter", "parameter": "item", "details_parameter": "item"},
        {"c": 2, "style": "quantity", "contains_value": "parameter", "parameter": "quantity"}
      ]}]
    }
  }
}
```

## Compose a document

The following example uses the template above. Pass the active form when resolving a template to use its application context. References can carry a display name and a separate drill-down target.

```ts
import {resolveTemplate$, sys_spreadsheet_orientation} from "typeser/spreadsheet"

const template = await resolveTemplate$(metadata, form)
const sheet = template.create_document_$("Warehouse quantities")
sheet.page_settings$.orientation$ = sys_spreadsheet_orientation.portrait$

const header = template.get_area$("Header")
header.parameters$.set$("warehouse", warehouseName)
sheet.repeat_rows$ = sheet.put$(header)

const row = template.get_area$("Row")
for (const item of items) {
    row.parameters$.fill$({item: item.name, quantity: item.quantity})
    row.details$.set$("item", {ref: item.ref_guid_$})
    sheet.put$(row)
}
```

`get_area$("Row|Quantity")` selects the named intersection. `get_area$("R1C1:R4C2")` extracts a rectangle. Each call returns an independent area. `put$` appends below the preceding block and `join$` places a block on its right, aligned at the top. Use `check_put$` before appending a signature block, and `put_horizontal_page_break$` to move it to a fresh page. Use `freeze$` for screen headings and `repeat_rows$` for printed headings. Group detail rows between `start_row_group$` and `end_row_group$`. [Layout API](../src/platform/spreadsheet/document.ts) · [Complete JSON types](../src/platform/spreadsheet/schema.ts)

## Read data and preview

In a query-based report, right-click a cell or press **Shift+F10** to see its available actions. A double-click also opens this menu when the report offers a choice. **Drill down by field** opens a second level. **Esc** returns one level at a time. Clicking another cell closes the whole menu and selects that cell. Double-click a column heading to sort where the report allows it.

In the report or its print preview, use the control beside a group label to collapse or expand its rows. With the control focused, press **Left** to collapse or **Right** to expand. Excel retains the group levels and the placement of subtotals above or below the detail rows. Use the original report for drill-down. Its preview and exports omit cell action tokens.

Select a chart bar to inspect the records behind its value. The interactive chart and the printed image share one position above the numeric summary. See the [Sales Margin variant](../solutions.demo/demo_typeser/reports/demo_sales_analysis.skd.json). A link such as `/sales-margin?skdVariant=WarehouseChart` opens a named variant directly. Access checks and saved report settings still apply.

Bar, stacked bar and line charts keep category labels horizontal when all names fit. If any name needs more space, the chart tilts all category labels 45°. Only names that still do not fit end in an ellipsis. The same rule applies on screen, in print and in the chart image embedded in XLSX. Hover over a bar or point to see the full name. The summary table and XLSX cells retain the original names.

Register a non-mutating `md_command` in `sys_command_group.print$` with `multi_row$`. Read the selected records and their lines together in PostgreSQL under the effective user's permissions. Each entry in the preview packet contains a composed document and can supply a template for the administrator to edit. [Warehouse print command](../solutions.demo/demo_typeser/shared-ui/printing/warehouse-print.ts) · [Batch query](../solutions.demo/demo_typeser/triggers/demo_stock_print-custom_trigger.sql) · [Grouped report](../solutions.demo/demo_typeser/shared-ui/printing/stock-print.ts)

- Set `view_settings.read_only` to `false` to offer **Edit before print** on an editable form. Sheets are protected by default. Double-click a cell or press F2 to edit the preview copy. Enter applies the text and Escape discards it.
- **Template…** lets a site administrator download the active template, upload a replacement, preview it and save it. The next print uses the saved site variant. **Restore default template** restores the file from the configuration.
- **Download → Excel (.xlsx)** saves the active tab with numeric values, dates, merged cells, outlines, embedded graphics and repeated headings. **Download → HTML** saves the packet, including its images. **Download → PDF** uses the browser’s print dialog.
- Select a range with the mouse or Shift and the arrow keys. The status line counts and sums numeric values. Ctrl+C copies a styled table and tab-separated text. Ctrl+F searches the sheet, including rows outside the visible window.
