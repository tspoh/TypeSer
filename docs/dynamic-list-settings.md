# Dynamic list settings

## Row actions, selection and quick filters

A table command bar can serve both a single row and a set of checked rows. Bind the bar to the table with `command_source$`. A button whose command declares `current_row_use$: ui_enum_current_row_use.use$` appears at the right of the row. A button whose command declares `parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$` appears above the table when rows are checked. A configuration `md_command` with the same parameter mode receives an array of typed object references. [Configuration commands](commands-and-shortcuts.md#configuration-commands)

```tsx
import {sys_command_parameter_usage_mode} from "typeser"
import {sys_ui_form_command} from "typeser/ui-items"

<Commands$ command_source$={Lines$}>
    <Process$ command$={sys_ui_form_command.adjust_value$({
        title$: "Process selected lines",
        parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$,
        action$: () => processLines(Lines$.selected_rows$),
    })}/>
</Commands$>
```

Here `processLines` is the application's handler. In a local table, each selected key is a row ID in the bound collection. A Dynamic View exposes the full server key, including all components of a register key. Checking boxes leaves `current_row$` available for navigation. Shift-click selects a range. In a virtual list the header checkbox covers the loaded rows and the selection toolbar shows their count.

| Table property | Behavior |
| --- | --- |
| `row_actions_show_type$` | `auto$` and `show_on_hover$` show buttons on desktop hover and a menu on touchscreens. `dont_show$` keeps row commands in the command bar. |
| `read_only$` | A local tree or table in read-only mode excludes the standard commands for adding, editing, duplicating and deleting rows. An authored inspection command can still run. Right-click and Shift+F10 open a context menu only when the row has available actions or the cell has quick filters. |
| `selection_mode$` | A table with an available bulk command enables checkboxes automatically. Use `multi_row$` to request checkboxes explicitly or `single_row$` to use only the current row. |
| `selected_rows$` | The current selection of keys. Use it in a form command, or subscribe to the table item's property path. |

Right-click a filterable Dynamic View cell to filter by its typed value. On a phone, tap the cell and open its row menu. An empty cell offers an *is empty* condition. Removing a chip clears its condition and preserves the other list filters. Custom role-filtered lists such as **Suppliers** and **Customers** keep their form-owned filter throughout. [Counterparty list source](../solutions.demo/demo_typeser/shared-ui/counterparty-list.tsx)

A `Ref<T>` returned inside a record carries its identity and published presentation fields. For other attributes, load `await ref.get_object_$()` under the current user's permissions before rendering the value. A table-cell data path alone does not load a referenced object. The Warehouse document shares one SKU read across the unit and code cells and reacts when a line changes SKU.

## List settings at runtime

Double-click a document in a Warehouse journal, or focus its row and press Enter or F2, to open its form. The `row` URL parameter selects a record. Add `&open` to open its form directly. On a reference choice form, Enter returns the selected value to the calling field.

Set `read_only$` on a Dynamic View to open its records for inspection. Leave it unset on an editable journal. The user's permissions and the document's own rules still apply. For example, a later posted inventory closes earlier posted receipts for that warehouse. The receipt form shows its lines and the reason for the restriction.

The row menu uses the user's permissions for the record type. Clicking a command such as **Mark for deletion**, **Delete permanently** or **Post** reads the selected record and checks that operation. If the record is restricted, the command displays the server's reason before requesting confirmation or changing data. Scrolling or hovering over the list does not request per-record permissions.

Open **All actions → Configure list…** in a Dynamic View. On **Filter**, select a field on the left and click **Select**, or double-click the field. In **Goods receipts**, choose **Date → Between**, then enter the start and end timestamps. Both endpoints are included. To match either of two conditions, select their rows with Ctrl-click (⌘-click on macOS), choose **Group conditions**, then change **AND group** to **OR group**. Groups can be nested. Clear a row’s checkbox to suspend the condition or the whole group.

The field type determines the editor. Numbers use the field’s precision, date and time fields have calendar or time inputs, and Boolean fields offer Yes and No. A catalog reference opens its choice form. For a union, select the concrete value type first. **In list** lets each member use its own admitted type. **Filled** takes no operand. The **ƒ** button switches a scalar comparison to another compatible field.

In **Items (SKUs)**, choose **Ingredient** under **Item kind** and expand **Pantry** to see **Rolled oats**. In the source hierarchy, item filters keep all available folders visible, including folders with no matching items. For example, **Supplies** stays visible when its **Shipping carton** is filtered out. In a flat list, the same filter shows only matching rows.

When a reference field accepts only folders, the choice form applies its filters to the folders themselves. For example, filtering by folder name limits which folders the user can select.

On **Order** or **Grouping**, add fields from the left pane and use the arrows to set priority. An unchecked row keeps its place for later. **Order** also lets you select ascending or descending for each field.

On **SKU stock**, open **Grouping** and clear **Use source hierarchy** to edit the grouping fields. Choose **Unit of measure** to group the SKUs by unit, or leave the list of fields empty to see a flat list. Select **Use source hierarchy** again to show the SKU folders. Your grouping fields stay visible in the disabled tables so you can use them again. On a list without folders, such as **Goods receipts**, the hierarchy checkbox is disabled and you can group by the fields available for that journal.

In **Items (SKUs) → Group by → Item kind**, a blank heading contains folders because the field applies only to items. If you also have an item with an empty kind, a second blank heading contains those items. Expand either heading to see its members. The other reference groups are ordered by their displayed names. Grouping a number, date or boolean uses the type’s display format.

With **Use source hierarchy** selected, a field filter keeps folders available for navigation, even when the condition tests a folder-only field. Switch to a flat list or group by a field to see only matching rows. For reference fields, **Not filled** includes both an inapplicable field and a typed empty reference. An equality filter set to the empty reference selects only rows that actually store that reference.

**Finish editing** applies all four tabs together. **Cancel** discards the draft, including changes to the hierarchy checkbox. Column-header sorting and **Group by** share these settings. Locked settings also govern header clicks, the row’s quick filter and grouping commands. A reference picker keeps the working list’s saved settings separate.

Filtering uses the SKD field paths and typed values of the current View. A range is an AND group with `greater_or_equal$` and `less_or_equal$` children. The list settings editor preserves form-owned inaccessible filters, including the supplier and customer role filters in Warehouse. For a programmatically constructed View, give the table a stable `settings_identity$` to retain the user's settings across visits when the application provides a user and site identity.

In a source tree, folders that fall outside the filter stay visible for navigation. Only rows matching the filter contribute to the report count and totals, just as in the flat list and export.

## Totals and full list exports

Bind a flat table once when creating the form. Pass numeric row paths in the order required by the label. The callback receives `"loading"`, `"failed"` or a completed result. The returned function reads the ordered rows for print or XLSX on demand.

```ts
const readReport$ = Rows$.bind_report_$(() => [Rows$.rowPath_$.cost$], result$ => {
    Totals$.title$ = typeof result$ === "string" ? result$ :
        result$.count$ + " positions · " + formatUsd$(result$.sums$[0])
})
```

The server applies the view parameters, fixed and user filters, search and row permissions before counting and summing. Each report window and its totals are calculated in one SQL statement over the same filtered rows. Totals cover all matching rows, even when the window shows only a subset. Changing the selection invalidates late replies. A new window, refresh or full export can see newer committed data. The server does not keep a transaction open between requests.

Call `await readReport$()` for a flat export. Its rows and sums come from one SQL statement. The result includes the displayed columns and any hidden measures requested by the binding. It uses table cell text for nonnumeric values and keeps numbers numeric. Custom JSX cells need their own print formatting. Tree expansion, group headers and checked rows do not define the report selection. The server rejects exports above 50,000 matching rows. Filter the list to reduce memory use in the browser.

## Format list rows and individual fields

In the configurator, add an item under **Styles**, give it a unique name and enter CSS declarations in the multiline editor. For example, `background-color: light-dark(#ffe3ce, #64341f); color: light-dark(#762906, #ffdfc8)` specifies both themes. The middle cells in the second and third preview rows show the result. Saving the configuration and its sites makes the style available by name in each application.

In **Configure list… → Conditional appearance**, choose **Add rule**. On **Format**, choose a style. On **Condition**, use the same fields, comparisons, ranges and groups as the list filter. To compare two columns, choose **Compare with another field**. On **Formatted fields**, select the columns to color. An empty selection formats the whole row. Rules run from top to bottom. If two matching rules set the same CSS property, the lower rule supplies its value. **Finish editing** saves the changes for this list in the browser. **Reset settings** restores the configuration defaults.

A form can use the same API for a named style, CSS declarations or a CSS Modules class. `rule$.appearance$.set_style$(low_stock)` selects configuration metadata by stable type code. `rule$.appearance$.set_style$("font-weight: 700; color: var(--v-focus-color)")` takes literal declarations. `rule$.appearance$.set_style$(styles.overdue)` uses a CSS Modules export. The `SKU stock` form compares its balance and minimum fields and targets just the balance column. [Warehouse example](../solutions.demo/demo_typeser/forms/demo_stock_report.tsx)

### Choose which fields a list can group or sort

Set `use_restriction$` on a field in the Dynamic View's `fields$` collection. Each flag applies to one operation. For example, a document number makes a useful sort key, while a posting status makes a useful group.

```ts
import {md_dynamic_view} from "typeser/query/dynamic-view"
import {demo_purchase_receipt} from "./md"

const journal$ = md_dynamic_view.adjust_value$({
    main_table$: demo_purchase_receipt,
    fields$: [
        {field$: {field$: demo_purchase_receipt.fields_$.code$.name$, use_restriction$: {group$: true}}},
        {field$: {field$: demo_purchase_receipt.fields_$.posted$.name$, use_restriction$: {order$: true}}},
    ],
})
```

| Flag set to `true` | Effect |
| --- | --- |
| `group$` | Omit this column from **Group by**. |
| `order$` | Omit the sort control from the column header. |
| `condition$` | Omit the field from user filters and field search. |
| `field$` | Exclude the field from output column selection. |

An omitted or `null` flag uses the normal rules for the source and field type. Set a flag to `false` to allow that operation when the field supports it. The example keeps automatic field discovery. Set `auto_fill_available_fields$: false` and declare every field the list needs to use an explicit set. A field used only by a fixed filter can be declared with all four flags set to `true`. For declared string-length and B-tree index size limits that govern sortable and searchable fields, see [String lengths and index budgets](architecture.md#string-lengths-and-index-budgets).

For a custom query, put the same flags on the result field and keep its `logical_id$` stable across revisions. When saved settings are reopened, TypeSer keeps the grouping levels, sort keys and filter conditions that still apply. [Complete Warehouse report example](../solutions.demo/demo_typeser/forms/demo_inventory_movements.tsx)

Use `const fields$ = dynamicViewFieldPaths$(rows$())` to refer to projected fields in a form. For example, `fields$.quantity$` supplies the logical path for sorting or conditional appearance and keeps working when the production build shortens property names. [SKU stock form](../solutions.demo/demo_typeser/forms/demo_stock_report.tsx)
