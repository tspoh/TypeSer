# Reactive forms

A warehouse document form edits a draft. Its `parameters$.main$` identifies the document. Bind materialized fields to typed paths on that draft. The field metadata supplies the editor and the warehouse picker. [Purchase receipt form](../solutions.demo/demo_typeser/forms/demo_purchase_receipt$form_object.tsx)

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

By default, a Markdown editor uses the available width up to 76 form units and reserves ten rows for the toolbar and text. Use `width$` and `height$` to set the size explicitly. In both modes the text scrolls inside the field and the formatting toolbar stays in view.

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

## Route parameters and form instances

Two hooks control how one form class handles multiple contexts and URL query parameters:

- **`AppManagerParameters.route_parameters_$(class$, url$)`:** Supply this callback when configuring the application shell (`app_manager`). Whenever a navigation route or Home resolves to `class$`, the shell calls `route_parameters_$(class$, url$)` with the parsed `URL` and merges the returned object into the opened form's `parameters$` before built-in route keys (`tab_index_$`, `row_url_$`, `open_row_$`, `new_row_$`) are added.
- **`unique$` on `Sys_ui_form_parameters`:** Controls form-instance deduplication for non-`lock_owner$` forms. With `unique$: false` (the default), opening the same form class under the same `owner$` activates the existing instance. With `unique$: true`, every open creates a separate instance. Passing any other key (such as a record reference, string key or metadata class token, compared with `Object.is`) maintains one reusable instance per `(form_class_$, owner$, unique$)` tuple, and `reinitialize_$()` preserves the previous `unique$` unless overridden.

The application shell synchronizes `row`, `open`, `new` and `tab` with browser history for the active form. The `by_user` context applies across the application. A direct link such as `/stock-write-offs?new` opens the creation form. Links in the standard navigation menu carry only the destination path and any active `by_user`. Choosing another list does not repeat the creation request or copy the development login token, filters or fragment. The destination can still publish its own selected row or tab.

For a setting that should follow same-tab menu navigation, pass its query key in `app_manager.Launcher$({navigation_query_keys$: ["units"]})`. The manager reads the current value at click time. Copying the link or opening it in another tab uses the plain menu address.

On desktop, the standard navigation panel starts in automatic mode (`nav_tree_open$ = null`). It stays hidden on the site's Home form and opens on other forms. Using the header toggle or **Settings** fixes the panel open or closed across pages and workspace tabs until the application reloads. The compact menu closes after a menu selection and leaves the desktop choice intact.

For custom per-form state, read query values in `route_parameters_$` and manage history updates explicitly. Use `unique$` when multiple contexts can stay open together.

## Open a link through the application manager

Suppose a user has an unsaved edit and follows a link to **Stock write-offs**. Pass the owning manager's navigation callback to `Link$` so the manager can check whether the current form may close. The two links below use the same Warehouse route. The first leaves navigation to the browser. The second asks the manager to open the list in the running application.

```tsx
import type {AppManagerShellContext} from "typeser/app-manager"
import {Link$} from "src/platform/ui/common/Link"

function stockLinks(context$: AppManagerShellContext) {
    const to$ = "/stock-write-offs"
    return (
        <nav>
            <Link$ to$={to$} inherit_query$={false}>Open with the browser</Link$>
            <Link$ to$={to$} inherit_query$={false}
                   onNavigate$={route$ => void context$.navigate_$(route$)}>
                Open in the application
            </Link$>
        </nav>
    )
}
```

Both links render an anchor with a real `href`. Here `inherit_query$={false}` keeps the active `by_user` and leaves behind the source form's filters and fragment. With the default setting, `Link$` carries the current query and fragment forward. A different pathname drops the source `row`, `open` and `tab`. Destination parameters take precedence.

`Link$` runs any `onClick` handler first. It intercepts a click only when all these conditions hold.

- The link has an `onNavigate$` callback. The user made a primary click without Alt, Ctrl, Meta or Shift, and no handler has called `preventDefault()`.
- `to$` starts with `/`. The resolved URL has the same origin and the same `by_user` value as the current page.
- The link has no active `download` attribute and its target is absent, empty or `_self`.

On interception, `Link$` prevents browser navigation and passes the resolved path, query and fragment to the callback once. Let the manager handle the result, including a declined close. Avoid triggering a second navigation in `onClick`. To check the example, click the second link normally, then Ctrl-click or Command-click it. Only the first click should reach the manager. [Warehouse links](../solutions.demo/demo_typeser/forms/demo_home.tsx) · [Click handling](../src/platform/ui/common/Link.tsx)

## Spacing between form items

Forms, usual groups and tab pages leave a gap between adjacent items. With the default `Auto` setting the gap equals `ui_enum_form_item_spacing.half$`, or 5 CSS pixels at 100% form scale. It scales with the form and rounds to the nearest pixel. A field and its caption stay together.

Leave `horizontal_spacing$` and `vertical_spacing$` unset for the default. Set the relevant property on the parent container when its children need a different gap. For example, `horizontal_spacing$={ui_enum_form_item_spacing.none$}` joins the items in a row. A container with its own `class_name$` controls its internal layout through CSS.

## Styling forms, themes and portaled overlays

Choose the styling entry point that matches how much of TypeSer's built-in layout you want to keep:

| Mechanism | Scope | Preserves auto-layout? | Use when |
| --- | --- | --- | --- |
| `Form$.theme_class_name$` and `<OverlayThemeScope$>` | Form viewport, floating window `<section>` and all portaled overlays (`fieldDropList`, `fieldChoicePanel`, `fieldValidationBalloon`, `dropdownMenu`) | **Yes** | Overriding `--v-*` / `--ts-negative-color` CSS custom properties or theme classes for a form, workspace or portal while keeping automatic grid/window sizing. |
| Typed item properties (`back_color$`, `text_color$`, `border_color$`, `font$`, `mark_negatives$`, `footer_*`) | Single control, label or footer cell | **Yes** | Highlighting individual fields, captions or numeric footers declaratively. |
| Dynamic View conditional appearance | Matching list rows and cells | **Yes** | Highlighting rows or cells based on data conditions. |
| `class_name$` on `Form$` or a form item | That element (and for `Form$.class_name$`, both the floating window `<section>` and viewport `<div>`) | **No (opts out on affected controls)** | Building a bespoke custom-CSS page or dashboard layout where your stylesheet owns widths, heights and flex/grid rules. |

### Where `class_name$` disables automatic layout

Setting `class_name$` intentionally hands layout geometry to custom CSS on several core containers:

- **`Form$.class_name$`:** Disables automatic viewport layout/padding (`groupContentStyle$`) on the inner viewport `<div>` **and** is applied a second time on the outer floating window `<section>` (disabling automatic floating-window `width$`, `height$`, `minHeight`, `maxWidth` and `maxHeight` calculations). Avoid setting padding, shadows or borders on `Form$.class_name$` when a form can open as a floating window, or use `Form$.theme_class_name$` instead when you only need theme tokens.
- **`sys_ui_f_group_usual.class_name$`:** Opts the group out of `group-layout.ts` grid/stretch placement and renders a plain wrapper `<div>`.
- **`sys_ui_f_button.class_name$`:** Omits default button geometry, font metrics and the standard `.formButton` styling.
- **`sys_ui_f_table_view.class_name$`:** Omits automatic cover sizing, natural-size measurement (`data-natural-size`) and single-column `horizontal_stretch$`.

By default, an explanatory label wraps within a managed column without widening the whole window. In a CSS layout or a group sized to its contents, labels and links contribute their natural width so the group can fit the text. A wrapping row can move a link to the next line as a unit. An automatically sized tab body fits its panel and scrolls internally when a control needs more room.

### Propagating theme scopes to portaled overlays

Dropdown lists, reference pickers, validation balloons and menus render through portals into the active top-layer `<dialog>` (via `fieldPortalHost$()`) or `document.body`, outside the form's DOM subtree. Set `theme_class_name$` on `<Form$>` — or wrap any sub-region in `<OverlayThemeScope$ class_name$={styles.theme}>` imported from `typeser/ui` — to propagate those CSS classes onto the form, its floating window and every portaled overlay without disabling automatic layout or breaking focus traps and positioning:

```tsx
import {OverlayThemeScope$} from "typeser/ui"
import styles from "./warehouse-portal.module.css"

function FormJSX(form$: FForm<Form>) {
    const {Form$, createMaterializedItems_$} = form$
    return <Form$ theme_class_name$={styles.portal}>
        {/* Built-in auto-layout stays active; dropdowns, choice panels,
            validation balloons and menus inherit styles.portal */}
    </Form$>
}
```

For a complete custom-themed CSS Module using `light-dark()` custom properties, see [warehouse-portal.module.css](../solutions.demo/demo_typeser/shared-ui/warehouse-portal.module.css).

### Platform CSS custom properties

TypeSer defines its base palette and focus/elevation tokens in [common-preload.css](../src/platform/styles/common-preload.css) using CSS `light-dark()` tied to `html` `color-scheme` (switched by `prefers-color-scheme` and `html[data-typeser-inverted-theme]`):

| Token | Role |
| --- | --- |
| `--v-bg-base`, `--v-t-bg` | Primary viewport background and table surface background |
| `--v-bg`, `--header-bg` | Secondary panel/chrome surface and table/window header background |
| `--v-text-color` | Default foreground text color |
| `--v-button-bg`, `--v-button-hover-bg` | Standard button fill and hover fill |
| `--v-button-default-bg`, `--v-button-default-hover-bg`, `--v-button-default-border` | Primary/default button fill, hover fill and border |
| `--v-bg-active` | Active/highlighted subtle surface |
| `--v-row-active-bg`, `--v-row-active-color` | Active selected table row background and text color |
| `--v-bg-impotant` | Subtle highlight surface for emphasized cells/notices |
| `--v-border-color`, `--v-border`, `--v-tb` | Standard hairline border color, border shorthand and table cell border |
| `--v-danger`, `--ts-negative-color` | Destructive/error accent and negative-number / invalid-cell highlight (`#c62828` fallback) |
| `--v-focus-color`, `--v-focus-shadow` | Focus outline color and ring shadow |
| `--v-popup-shadow` | Drop shadow for floating popups and portaled menus |

**Compatibility rules:** Keep `light-dark()` pairs aligned with `color-scheme` on your theme container so portaled controls match light and dark modes automatically. Never override `box-sizing`, virtualized row `position`/`transform` or native top-layer `<dialog>` stacking inside custom theme scopes; customize table and overlay surfaces through the tokens above.

## Data paths and form items

A binding to a declared form field addresses that field. Other metadata fields on an object form address the main object. For example, `path_$.items$` can bind a scalar or file named `items$` on the main object. A column's `row$` root addresses the bound row. Reads, changes, validation and subscriptions resolve the same owner. Use typed paths to preserve these distinctions after property mangling.

If the main object declares a nested field `items$.Text$` and the form registers a control named `Text$`, bind the input to `form$.path_$.items$.Text$`. Edits and subscriptions use the object field whenever the model declares the full path, including deeper fields such as `form$.path_$.items$.Text$.nested_note$`. Read the control itself through `form$.items$.Text$`. Use `Text$.path$.title$` for its title, even when `form$.path_$.items$.Text$.title$` is also a field of the model. Assigning a value directly to a control registry entry through a data path is rejected.

## Required fields and code editing

Select a field in the configurator and set **Required** to apply a rule wherever that type is edited. The same property is available as `required$` in `instanceFields$`. A required collection needs at least one row. Make a column required on the row type to check its value on every row, including collapsed tree branches.

| Standard field | Default |
| --- | --- |
| Catalog `description$` and `owner$` when present | Required |
| Characteristic type plan `description$` | Required |
| Document `date$` | Required |
| Information and accumulation register `period$` when present, including turnover registers | Required |
| Custom fields and collections | Optional |

**Auto** uses the standard field list above. The configurator shows the result as **Auto (Yes)** or **Auto (No)**. A document reserves `date$` for its standard date. A row type can have an ordinary `date$` field, which is optional by default.

Choose **No** to make a catalog's standard `description$` optional. Save to TS keeps `required$: false` for that field. It omits the same setting on an ordinary optional field. Choose **Yes** to require a custom field. Clearing the setting restores [Auto](architecture.md#boolean-properties-on-fields-and-form-items).

Auto-numbered codes stay available for assignment during the write. Editing a standard `code$` in an auto-numbered catalog, characteristic type plan or document asks for confirmation before accepting the first edit. Set `warning_on_edit_representation$` to `ui_enum_warning_on_edit_representation.dont_show$` on a particular input to suppress the question.

Empty references, `null`, blank strings, zero and empty dates fail the check. Both Boolean values count as filled. The check follows embedded values and applicable fields, including fields omitted from the form. It stops at references. Use the embedded type's fields to require content in an always-present object.

| Action | Automatic check |
| --- | --- |
| Save an ordinary object or a document without posting support | Yes |
| Save a draft of a document that supports posting | No |
| Post, post and close, or save an already posted document | Yes |
| Cancel posting, set or clear the deletion mark | No |

With `auto_fill_check$` omitted, standard form actions apply the type rules. Set it to `true` to also run the form handler and the checks selected by `auto_mark_incomplete$`. Set it to `false` to disable automatic checks on this form. Explicit `await form$.check_filling_$()` runs the full check even on a draft. A form handler can adjust its own checked paths. The type rules still apply. Posting directly from a list checks the document without opening its form.

In a standard TypeSer project, import the helper for checks outside a form.

```ts
import {missingRequiredFields$} from "src/platform/runtime/required-fields"
```

Call `missingRequiredFields$(object$, object$.metadata_$)` from [the runtime helper](../src/platform/runtime/required-fields.ts). An empty result means the type rules passed. Programmatic `write_$()` and direct database operations do not run these interactive checks. Enforce business invariants in the server write pipeline.

## Boolean fields in generated forms

[Open a new shipping box](https://typeser.com/shipping-boxes?preview=new) in the Warehouse demo. TypeSer generates both the list and the record form from the [catalog model](../solutions.demo/demo_typeser/md.tsx). The new box opens as a temporary draft over the list. Close it to discard your changes and browse the three sample boxes. Open **Breakfast hamper** to see a box with two items.

The catalog opts into `?preview=new` by supplying `default_list_preview_title_$`. The generated list opens a detached draft with **OK** and **Cancel**. The ordinary **Create** command still requires permission to create records.

| Field | Default control | What to try |
| --- | --- | --- |
| Fragile | Checkbox | Check it and clear it. |
| Signature required | Drop-down list | Change **No signature needed** to **Collect a signature**. |
| Insured | Switch | Turn it on and off. |
| Weight (kg) | Decimal input | Enter `0.755` for 755 grams. The declared value in USD uses two decimal places. |
| +1 · Local contact phone | Masked input | Type `2125550101`. The form displays `(212) 555-0101`. |
| Notes | Markdown editor | Add a heading and a list of delivery instructions. |

Open **Dimensions (cm)** and enter the length, width and height. Accept the embedded object, then open **Contents** and add an item and quantity. The dimensions belong to this box. Each row in the table has its own item reference and quantity.

A single-line string type can set `mask$` to `"(999) 999-9999"`. Each `9` accepts one digit. A nonempty field mask takes precedence over the type’s mask. The editor accepts digits or a number formatted with that mask and passes only the digits to `regexp$`. In this example, the phone number can be empty. Both the form and PostgreSQL require ten digits when a number is supplied.

For a two-state flag, `sys_bool` and other `md_boolean` types use a checkbox by default. A Boolean subtype can set `mode$` to `sys_boolean_mode.choice$` for a list with the type’s `false_text$` and `true_text$` labels, or `sys_boolean_mode.switch$` for a switch in generated editors. The control changes how you edit the value. All three types use PostgreSQL domains over `boolean`.

A `sys_bool_null` field adds an indeterminate state for `null`. A numeric type with `mode$: sys_number_mode.checkbox$` uses 0, 1 and 2 for unchecked, checked and indeterminate. Mixed unions keep their type selector even when the current value is Boolean.

In a custom form, use `sys_ui_f_field_check_box` for a checkbox and set `three_state$` for nullable values. You can still select `sys_ui_f_field_input` or `sys_ui_f_field_radio` explicitly. [Warehouse access form](../solutions.demo/demo_typeser/forms/demo_stock_access$form_object.tsx)

## Add fields selected at runtime

The SKU catalog's characteristic binding uses its item kind to select property definitions. Switch between Rolled oats and Black tea to compare the resulting editors and values. An authored object form can embed them with `objectCharacteristicItems$(form$, form$.parameters$.object_characteristics_$)`. Saving the object and its edited property values uses one transaction. [Definition and storage](architecture.md#object-characteristics) · [Live exercise source](../solutions.demo/demo_typeser/forms/demo_feat_characteristics.tsx)

## Paging a table or tree

The four buttons below a table go to the beginning, previous page, next page and end. They report the visible range of data rows and disable at the corresponding boundary. A grid or treegrid also exposes the full logical row count and one-based indices, including its header when present. Spacer rows used for scrolling are hidden from assistive technology. [WAI-ARIA table and grid properties](https://www.w3.org/WAI/ARIA/apg/practices/grid-and-table-properties/)

### Union reference choices and search fields

A reference or scalar/reference union can declare fixed choice parameters and links. Each filter path belongs to a particular candidate class. For a union source, only values from compatible branches supply the parameter. An incompatible branch leaves the fixed fallback in effect, or omits the link when no fallback exists. A nonempty form-field or table-column policy replaces both attribute policy collections.

Interactive changes apply `Clear` transitively within an occurrence. Changes to a root or form field also clear linked fields in owned tables, all tree levels and embedded objects. Each row has a separate Local scope. A modal row editor reads local values from its draft and reads header and form filters from the owning form. Use `DontChange` to keep an existing selection while updating its filter.

Set `included_in_search_representation$` on a scalar field to support input by article, barcode or another identifier. Quick choice matches up to 20 space-separated prefixes in any order. Each prefix normally matches the beginning of a searchable field. With `word_search_$: true` it can match the beginning of any word in that field. Spaces separate words and punctuation stays literal. For example, `North ART-42` can match a description and an article on the same record. The dropdown and Enter accept the returned reference using its usual presentation.

### Radio fields, reporting periods and formatted captions

A radio field accepts a typed `choice_list$` of values and presentations. With an empty list it uses the bound enumeration in declaration order, or the two captions of the bound boolean type. Set `radio_button_variant$` to `tumbler$` for a segmented control. Use `orientation$` or `columns_count$` to arrange the options. Arrow keys move the selection. A change follows the same read-only, modification and event rules as a checkbox.

Bind a period field to a client `sys_standard_period`. Its 30 variants cover custom ranges, calendar periods, periods to date and rolling 7- or 30-day windows. Weeks start on Monday. All bounds are inclusive UTC dates. The chooser accepts a date to locate a calendar period or two explicit bounds. Either custom bound can be open. Resolve a relative period when executing a query so that a saved preset follows the calendar.

```ts
const period$ = sys_standard_period.adjust_value$({variant$: sys_standard_period_variant.this_month$})
const {start_date$, end_date$} = resolveStandardPeriod$(period$)
```

Pass the dates to the Dynamic View's begin and end parameters according to the query's boundary convention. The arrows shift a period and the clear button restores an open range.

Use `formattedString$` for a decoration's `formatted_title$` or a label's `formatted_value$`. Parts can supply text, font, foreground and background colors, a tooltip and a link. Each link calls its own click handler before the decoration's URL-processing event. Set `standard_processing$ = false` in that event to handle the URL in the form. Text containing markup displays literally.

`input_hint$` supplies a placeholder. With an inside caption the empty input shows its hint on focus. `password_mode$` masks text entry and shows eight bullets for a nonempty value in a label or table. `mark_negatives$` applies the theme's negative color to numbers, including signed drafts. `extended_tooltip$` supplies accessible help next to a field or group. Choose a `show_*` placement for inline text or `button$` for a help button.
