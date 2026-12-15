# Table and hierarchy forms

## Edit table rows and show totals

The Purchase receipt form binds its table to the document's typed line collection. A column can display text in the footer or subscribe to a form data path. `totals_$` exposes a sum for each numeric field. Adding, removing or changing a line updates the total, including values changed by form code. The footer shares the columns' widths and stays visible during scrolling. [Purchase receipt source](../solutions.demo/demo_typeser/forms/demo_purchase_receipt$form_object.tsx)

```tsx
import {ui_enum_column_edit_mode} from "typeser/ui-enums"
import {sys_ui_f_field_input, sys_ui_f_table_view} from "typeser/ui-items"

const {Lines$} = createMaterializedItems_$(sys_ui_f_table_view<typeof form$.lines$>)
const {Sku$, Quantity$} = createMaterializedItems_$(sys_ui_f_field_input)
return <Lines$ data_path$={form$.path_$.lines$} footer$>
    <Sku$ title$="SKU" data_path$={Lines$.rowPath_$.sku$}
        edit_mode$={ui_enum_column_edit_mode.enter_on_input$} footer_text$="Total"/>
    <Quantity$ title$="Quantity" data_path$={Lines$.rowPath_$.quantity$}
        edit_mode$={ui_enum_column_edit_mode.directly$}
        footer_data_path$={form$.path_$.lines$.totals_$.quantity$}/>
</Lines$>
```

| Column `edit_mode$` | What starts editing on desktop |
| --- | --- |
| `enter$` | Double-click the cell, press Enter or press F2. Typing in the selected cell starts a table search when enabled. |
| `enter_on_input$` | The same actions work. Typing a character also starts editing and replaces the selected value with that character. |
| `directly$` | Selecting the cell starts the editor. Numbers use the field's precision, dates use its date editor, and references keep their choices and validation. |

With cell selection (`row_selection_mode$={ui_enum_table_row_selection_mode.cell$}`) you can also use these commands with the default input mode. The grid respects read-only fields, form permissions and `change_row_set$`. On a narrow screen, a coarse pointer or a row containing nested data, **Add row** and **Edit row** open the row form.

**Enter and Tab.** Enter accepts an existing row in the first two modes. In a new row or a `directly$` cell, Enter advances to the next eligible field, skipping `skip_on_input$` fields. Tab and Shift+Tab also visit those fields and leave the table at its boundary. Outside the table, set the form's `enter_key_behavior$` to `ui_enum_enter_key_behavior_type.control_navigation$` to advance to the next control or `default_button$` to activate its default button.

**Row lifecycle.** Insert starts a new row and F9 copies the selected row. Escape discards a pending field edit first. Cancelling a new row removes it. On an existing row, values already accepted in other cells are kept. The table delivers these events in editing order.

| Event | When it runs |
| --- | --- |
| `on_before_add_row$`, `on_before_row_change$` | The handler can veto entry into a new row. |
| `on_start_edit$` | The event carries `new_row$` and `clone$`. |
| `on_change$` | The committed field fires first, followed by the table. |
| `on_before_edit_end$` | The handler can validate completion or cancellation. |
| `on_edit_end$` | The row has left edit mode. |

 Actual scrolling also requests departure. If both completion and cancellation are refused, the row remains editable while the viewport scrolls. Read `current_item$`, `current_data$` and `editing_$?.()` inside a handler.

Enable `auto_insert_new_row$` for continuous entry. Leaving an untouched new line in this mode removes the empty draft. Set `auto_add_incomplete$` to start a line when an empty table receives focus. Add and Insert append to a document's tabular section. An in-memory table can set `row_input_mode$` to position the inserted row in the list. In a direct editor, Ctrl+Home/End moves to the first/last row and Page Up/Down moves through the grid. Press Insert with the grid focused to start a new line. Alt+Shift+Delete invokes row deletion. For the footer, `footer_height$` counts row units. Individual columns support `footer_picture$`, `footer_font$`, `footer_back_color$`, `footer_text_color$` and `footer_horizontal_align$`.

At 100% form scale, an editable row reserves at least 29 CSS pixels. The editor fills the cell up to its border, including the buttons, even after a column resize. Numeric values stay right-aligned and vertically centered. The text has 8 pixels of padding on either side and the editor has no outer margin.

### Custom row-editor forms for memory objects

An `md_memory_object` used as a tabular-section or in-memory table row can declare its own default row-editor form by setting `owner$: my_row_type` and `main_object_form$: true` (with optional `main_form_sites$`) on an `md_form` class. Persistent-only form roles (`main_list_form$`, `main_choice_form$`, `main_folder_form$`, `main_folder_choice_form$`) are rejected for `md_memory_object` owners. **Save Sites** projects the effective `main_object_form$` flag per site just like persistent default forms. [Default forms by site](source-authoring.md#default-forms-by-site)

When **Add row**, **Edit row** or **Copy** (`F9`) opens a modal row form, the table selects `(row$.metadata_$ as Md_memory_object).main_object_form$` when present and falls back to the standard `sys_ui_memory_object_properties` form otherwise. Both the custom form and the standard fallback share the same native lifecycle and parameter contract:

- **Detached draft and acceptance:** The editor receives a detached copy in `parameters$.main$` alongside `accept_$`, `before_accept$`, `before_discard_$`, `choice_context_$`, `choice_fields_$` and `auto_fill_check$`. Accepting validates the draft, runs `on_before_edit_end$` and commits the changes back into the row before firing `on_edit_end$`. Cancelling discards the detached copy without mutating the source row (and deletes an unsaved new row).
- **Copying rows (`F9`):** Copying allocates a new `Row` identity in the `Tree` and fires `on_start_edit$` with `clone$: true` before building the detached copy for the row editor. The platform never resets application business fields automatically — clear application-specific identifiers, timestamps or statuses inside `on_start_edit$` when `event$.clone$` is `true`, and those cleared values propagate directly into the opened editor.
- **`main_object_form$` vs `on_row_editor_open$`:** Declare `main_object_form$` to replace the row-editor form for a row type across the application or specific sites. Use `on_row_editor_open$` on a specific parent table when that form needs to customize or inspect the opened editor instance.

### Validating local table cells from the parent form

Use [Required on the field type](reactive-forms.md#required-fields-and-code-editing) to require a row in a collection or a value in each row across forms. An empty optional table passes even if its row type has required fields. A required table with one empty row passes the row-count test and can still fail its column checks.

For additional form checks, `form$.check_filling_$()` and automatic form checking validate local editable tables bound to `RuntimeAttrTree`. The form-specific checks exclude `read_only$` tables and `md_dynamic_view`.

- **Automatic required-cell checks:** Set `auto_mark_incomplete$` on the table or on individual columns. After finishing any active inline cell edit, fill check scans **every** row in the collection — including offscreen virtualized rows — using `choiceValueIsFilled$` and `fieldAppliesToObject$`.
- **Custom cell and cross-row errors:** Inside `on_fill_check_processing$`, call `event$.report_table_error_$(tableItem$, row$, fieldTarget$, message$)` (or `event$.report_error_$({table$: tableItem$, row$, field$: fieldTarget$}, message$)`) to attach an error to a specific `(table, Row<R>, field)` cell, where `fieldTarget$` is a typed column item (`Label$`), a metadata field descriptor (`RowType.fields_$.label$`), or a typed row path proxy (`tableItem$.rowPath_$.label$`). Plain string property names are rejected so minification remains safe. Because addressing anchors to the `Row<R>` object rather than a visual index, messages survive sorting and reordering, display live row numbers in the **Messages** pane, and prune automatically if the row is deleted.
- **Navigation and visual marks:** Visible invalid cells receive `data-invalid-cell="1"`, and offscreen cells pick up their invalid mark when scrolled into view. Clicking a message in the **Messages** pane reveals any enclosing inactive `sys_ui_f_group_page` tab, scrolls the table to `row$`, activates the row and focuses the cell; editing that cell clears its invalid mark.
- **Hidden columns:** Columns with programmatic `visible$ = false` are never force-unhidden when a user clicks a validation message — the table activates `row$` and keeps the message with row and column context in **Messages**.

A dependent table can report a row under a parent that is currently unselected. Supply the ordered parent chain and a complete column path.

```tsx
event$.report_error_$({
    parents$: [{table$: Orders$, row$: order$}],
    table$: Lines$, row$: line$, field$: Lines$.rowPath_$.product$.code$,
}, "Choose a product code")
```

Each child binding must follow its parent's `current_data$`. A column item or a unique descriptor also works. Use the column item or full typed path if the leaf appears more than once. The form checks membership at each level. Message navigation selects the parents in order and rechecks the bound row before focusing it. Changing the selection cancels pending focus. Removing any referenced row invalidates the address.

## Hierarchical catalogs and characteristic plans

For the structural constraints on `md_scalar_ref_union`, `characteristic_string_types$` and `characteristics_binding_$`, see [Union and characteristic constraints](architecture.md#union-and-characteristic-constraints).

The automatic list can start grouped by one or more fields. In the catalog's `static$` specification, return the typed field descriptors from `default_list_group_fields_$`. For example, `demo_sku_kind_property` returns `[demo_sku_kind_property.fields_$.owner$]` to group assignments by **Item kind**. A saved grouping takes precedence on the next visit. **All actions → Reset settings** restores the configured grouping and column settings for that list.

A standard `parent$` field gives each row an optional parent. Add the standard Boolean `is_group$` to distinguish folders from items. A saved row keeps its kind for its entire lifetime. In a folder hierarchy the parent must be an existing folder. In either tree a row cannot be its own ancestor.

An application attribute or table section belongs to items by default. Set `use_for$` on the field declaration to allow folders. For example, a folder may carry a department prefix while both kinds have notes.

```ts
prefix$: {role: attr_scalar, type: sys_string100, code$: 21,
    use_for$: sys_attribute_use.for_folder$},
notes$: {role: attr_scalar, type: sys_string100, code$: 22,
    use_for$: sys_attribute_use.for_folder_and_item$},
```

The automatic editor, Copy and mandatory checks use the fields and sections applicable to the row. PostgreSQL stores SQL `NULL` in every inapplicable field, including table sections, file versions and a characteristic plan folder’s standard value type. An applicable field keeps its usual empty value. For example, an SKU without a kind stores the typed empty reference, whereas an SKU folder stores `NULL` in the same column.

When writing a folder from SQL, leave item-only fields unset. The object write API checks applicability after write handlers have run. Supplying a value for the wrong kind, even an empty reference or an empty array, returns a field-specific error. A characteristic plan always clears its standard value type on a folder. In TypeScript, reading a folder’s item-only table section gives an empty collection. Reading it and then saving the folder does not add that section to the write request. An explicitly authored form can display a control for the opposite kind. Its input returns to empty after saving the form.

Give an item-only or folder-only field `optional$: 1` in a presentation template so the other kind retains its caption. Give an image source and its generated variant the same `use_for$` scope.

Set the owning form's `main_folder_form$` or `main_folder_choice_form$` flag to supply a dedicated folder card or folder-only picker. Item cards use `main_object_form$`. Item and mixed pickers use `main_choice_form$`. Each missing role falls back to its standard editor or list. Opening a saved reference directly uses its stored kind.

A reference field accepts `choice_folders_and_items$` on its metadata or its form input. An explicit input setting wins. Auto selects items on ordinary references and folders on the standard parent of a folder hierarchy. In a parent picker the current object and all descendants are excluded. An ordinary reference's picker preference applies to interactive input, including a custom picker's return value. A configuration can still assign either kind programmatically.

| Picker mode | Suggestions | Select on a folder | Enter or double-click on a folder |
| --- | --- | --- | --- |
| `items$` | Items | Disabled | Open or close the branch |
| `folders$` | Folders | Return the folder | Return the folder |
| `folders_and_items$` | Items and folders | Return the folder | Open or close the branch |

Save to PG preserves data when widening `use_for$`. Narrowing or switching it clears fields and table rows that no longer apply. Promoting an item tree to a folder hierarchy converts referenced parents into folders and preserves links. Converting a folder hierarchy to an item tree preserves all records and links. A direct change to a flat catalog is refused while folders exist. To keep their identities and discard the links, publish the item tree first, then publish the flat catalog.

On older schemas, Save to PG also repairs a `NOT NULL` column that already has item-only or folder-only metadata. It clears values on rows where the field does not apply and preserves values where it does. Repeating the publication leaves those rows intact.

## Keeping columns visible during horizontal scrolling

Set a field or column group's `fixing_in_table$` to `ui_enum_fixing_in_table.left$` or `right$`. A group occupies one physical column, so its children stay together. The header, visible rows and footer use the same pinned positions. Selection checkboxes and row actions occupy the outermost positions when present. Dragging a column divider updates the offsets, including those of cached rows in a Dynamic View.

A field column accepts `password_mode$` and `mark_negatives$`. The same settings apply to the bound footer value. The table uses `--ts-negative-color` for negative numbers.
