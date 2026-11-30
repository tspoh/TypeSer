# Reactive forms

A warehouse document form edits a draft. Its `parameters$.main$` identifies the document. Bind materialized fields to typed paths on that draft. The field metadata supplies the editor and the warehouse picker. [Warehouse document form](../solutions.demo/demo_typeser/forms/demo_stock_document$form_object.tsx)

This shortened form exposes two fields used in the document.

```tsx
function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$, path_$} = form$
    const {Commands$} = createMaterializedItems_$(sys_ui_f_group_command_bar)
    const {Date$, Warehouse$} = createMaterializedItems_$(sys_ui_f_field_input)
    return <Form$>
        <Commands$/>
        <Date$ data_path$={path_$.date$}/>
        <Warehouse$ data_path$={path_$.warehouse$}/>
    </Form$>
}
```

Changing **Date** updates the draft. Selecting a warehouse assigns a typed reference. The standard **Save** command validates the latest field edit and writes the draft. When validation fails, the draft stays open for correction.

## Choose or create a reference

Create a goods receipt and open the **Warehouse** suggestions. **Show all…** or F4 opens the choice form. Double-click a warehouse, press Enter or choose **Select** to return its reference. Shift+F4 opens the selected object's card when the user has view permission.

The dropdown arrow offers **Show all…** in both a form field and a table cell. Set `choice_button_representation$` to `ui_enum_choice_button_representation.show_in_input_field$` to display the full chooser on the field, or use `show_in_drop_list_and_in_input_field$` to offer it in both places. `drop_list_button$={false}` hides the arrow. `choice_button$={false}` disables the full chooser, including F4.

When the user can create the target record, **+ Create** opens its new card from the suggestions or choice form. Saving returns the new reference to the original draft. To limit a particular field to existing warehouses, set its own `create_button$` property.

```tsx
<Warehouse$ data_path$={path_$.warehouse$} create_button$={false}/>
```

## Edit Markdown

Set `mode$: sys_string_mode.markdown$` in a string type's `staticFieldValues$` to enable Markdown in bound inputs and labels. Users edit the formatted text directly, including headings, list items and table cells. The toolbar and Ctrl/Cmd+B or Ctrl/Cmd+I apply formatting to a selection. Enter starts a paragraph or list item. Shift+Enter inserts a line break. Leaving the field or pressing Ctrl/Cmd+Enter commits its Markdown string and updates bound labels. To override the type on one form, set `extended_edit$` on a string input or `markdown$` on a label to `true` or `false`.

Right-click selected text or press Shift+F10 to open the formatting toolbar beside it. Shift+right-click opens the browser menu. On a touch screen, hold a word and adjust the selection handles. The same formatting toolbar follows the selection. Choose Bold, Italic or another format. Escape dismisses the toolbar.

**Table** inserts a two-column table. Place the caret in a cell to add or delete rows and columns. **Link** or Ctrl/Cmd+K opens the address and display text for a new or existing link. **Remove link** keeps its text. **All actions** includes every formatting command and the field’s **Clear** action when enabled.

Choose **All actions → Edit Markdown source** to edit the same draft as plain Markdown. **All actions → Visual editor** returns to formatted editing. Both modes use the field’s usual commit and validation behavior.

A Markdown input with automatic height reserves ten form rows for the toolbar and text. Set `height$` to choose another size. In both modes the text scrolls inside the field and the formatting toolbar stays in view.

Click or tap **Continue writing…** below a final code block, table or other formatted block to start a plain paragraph. At the end of the code, ↓ moves to that line. Enter continues the code on a new line. Pressing Enter three times at the end of the block moves the caret into a plain paragraph and removes the two temporary code newlines.

## React to changes

Multiple editors can share a writable `data_path$`. In the release plan, **Handoff note** and **Dispatch note** both bind to `path_$.note$`. Committing either edit updates both fields.

For related tables, bind the detail table to a collection on the selected parent row, such as `Releases$.path$.current_data$!.workstreams$`. A workstream in turn owns its `checks$` table. Declare the scalar columns to show in each grid. Bind a detail group's `visible$` to the parent table's `path$.has_current_data_$` so its controls appear when a row is available. An editor outside the grid can write to the same row as an editable cell, for example through `Acceptance$.path$.current_data$!.summary$`. The bindings handle selection and edits at each level. [Release plan source](../solutions.demo/demo_typeser/forms/demo_feat_ui_reactive.tsx)

Use `use$` when another control depends on a value. Subscribe to the smallest path that drives the behavior. The development sign-in form uses this binding to put the current error message in a decoration.

```tsx
const {use$, path_$, createMaterializedItems_$} = form$;
const {Error$} = createMaterializedItems_$(Decoration);
use$(path_$.error$)(() => { Error$.title$ = form$.error$; });
```

Any producer that changes `error$` reaches the same subscription. For programmatic actions, use the registered control's `interaction_$` or `reference_interaction_$`. The public request guide uses these interfaces to fill an unsaved draft and ties its work to `form.lifetime_signal_$`. [Subscription in context](../src/platform/ui/form/system-forms.tsx) · [Request editor](../solutions.demo/demo_typeser/forms/demo_request$form_object.tsx)

## Link to a tab

Call `form$.bind_route_tabs_$(ShowcasePages$)` in the form builder to link a page group to the URL. The index follows the order of its child pages, starting at zero. For example, `/feature-text?tab=5` opens **Validation**. Selecting the first page removes `tab` from the URL. Browser Back and Forward restore previous selections. A nested group can keep its own selection while the outer group owns the URL. [Demo form](../solutions.demo/demo_typeser/forms/demo_feat_ui_text.tsx)

## Add fields selected at runtime

The SKU catalog's characteristic binding uses its item kind to select property definitions. Switch between Rolled oats and Black tea to compare the resulting editors and values. An authored object form can embed them with `objectCharacteristicItems$(form$, form$.parameters$.object_characteristics_$)`. Saving the object and its edited property values uses one transaction. [Definition and storage](architecture.md#object-characteristics) · [Live exercise source](../solutions.demo/demo_typeser/forms/demo_feat_characteristics.tsx)

## Paging a table or tree

The four buttons below a table go to the beginning, previous page, next page and end. They report the visible range of data rows and disable at the corresponding boundary. A grid or treegrid also exposes the full logical row count and one-based indices, including its header when present. Spacer rows used for scrolling are hidden from assistive technology. [WAI-ARIA table and grid properties](https://www.w3.org/WAI/ARIA/apg/practices/grid-and-table-properties/)
