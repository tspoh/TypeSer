# Configuration commands and shortcuts

Use the public form command helpers to build a button action, attach a shortcut or report a rejected operation to its owner. [Form command examples](platform-utilities.md#form-commands)

## Configuration commands

Add a command under **Commands** at the configuration root or under a persistent object's **Commands** node. An object command inherits its owner's reference type. For a common command, set **Parameter types** to concrete types or a base such as `md_document`. An empty list at the root defines an independent command. Assign the sites that should receive it.

| Placement | Use |
| --- | --- |
| Navigation | Open a list or run an independent action from a subsystem. Select `sys_command_group.service$` to use the enabled system menu. |
| Form command bar | Offer a single-row or multi-row action in compatible lists and object forms. Built-in groups include Print, Reports and Create based on. |
| Form navigation | Group related lists on the object card’s command bar. Users can open the same submenu under **All actions**. **Go to** discovers subordinate catalogs through `owner$` and register movements through `recorder$`. |

Select **Command groups → Add** to create a group. Set its **Name**, **Synonym** and **Category**. Use **Comment** for an authoring note. In the command's **Group** field, choose the category and synonym shown together, for example **Form command bar.Warehouse review**. In TypeScript, a command references the same group through a typed member such as `command_groups.warehouse_review$`. Local form buttons use `sys_ui_form_command`.

Choose one implementation per command.

- For a list, set `list_target$`. A parameterized action also needs `filter_field_id$`, the stable metadata ID of a reference field on the target. For example, an action on an item kind can open its property assignments with `list_target$: demo_sku_kind_property` and `filter_field_id$: standardAttributeIds.owner$`. A single selection produces an equality filter. Multiple references produce a membership filter. Both remain in force when the user edits list settings.
- For PostgreSQL, set `custom_trigger$` to a published CustomTrigger. A parameterized call puts its reference into the input field identified by `trigger_field_id$`. For multiple rows use a reference-list input field. The trigger receives the active server session and enforces its business permissions.
- For a client action, annotate the authored static handler with `CommandHandler$<typeof YourCommand>`. Save to TS generates the concrete parameter declarations from the model and retains the handler. The type of its first argument is `void`, a typed reference, or a readonly array of typed references.

For example, add the following class to the configuration's `children$` to let users copy the selected warehouse IDs. In a list, Ctrl-click or Cmd-click adds or removes a row. Ctrl+Space toggles the focused row from the keyboard.

```ts
import {app_site, demo_warehouse} from "./md"
import {md_command, sys_command_group, sys_command_parameter_usage_mode, type CommandHandler$} from "typeser"
import type {attr_type_list_wrapper} from "typeser/types"
import type {MdModelClassSpec, SpecStaticValues} from "typeser/types"

export class copy_warehouse_ids extends md_command {
    declare static readonly parameter_types$: attr_type_list_wrapper<typeof demo_warehouse>
    declare static readonly parameter_usage_mode$: typeof sys_command_parameter_usage_mode.multi_row$

    static spec_$ = {
        staticFieldValues$: () => ({
            code$: 0, representation$: "Copy warehouse IDs", sites$: [app_site.app$],
            group$: sys_command_group.reports$, parameter_types$: [demo_warehouse],
            parameter_usage_mode$: sys_command_parameter_usage_mode.multi_row$,
        } as const satisfies SpecStaticValues<typeof copy_warehouse_ids>),
    } as const satisfies MdModelClassSpec<typeof copy_warehouse_ids>

    static execute$: CommandHandler$<typeof copy_warehouse_ids> = async refs$ => {
        await navigator.clipboard.writeText(refs$.map(ref$ => ref$.ref_guid_$).join("\n"))
    }
}
```

Mark actions that change data with `modifies_data$: true`. Supply `ApplicationContext$.can_write_command_$` from the application's verified write grants for the current principal and the complete selection. The runtime requires an affirmative grant, checks the form's read-only state, and checks both again on invocation. The server remains responsible for authorizing the write. Use `picture$` for a menu icon, for example the URL of an SVG asset.

Save Sites projects commands into each site using their owner, parameters, destinations and trigger contract. Save to PG publishes the same numeric command codes for permission resolution. A command in the standard Create based on group declares `creation_target$` so the UI can check create access to the destination. [Configuration save commands](source-authoring.md#run-from-node)

### Table and picker commands

An ordinary table with `change_row_set$={false}` keeps its rows fixed. Users can still edit eligible cells. Set `read_only$` on the table for a view-only grid. In a checkbox picker, make the value column read-only and the checkbox directly editable. Users can toggle the flag and finish with **OK** or **Cancel**.

Dynamic lists also consult type permissions. A view-only list can open a saved record for inspection. A record-specific restriction such as a closed warehouse period keeps **Save** and **Post** visible with the reason they are disabled. **All actions** appears when commands overflow or the menu contains an available additional command.

### Live command permissions

Navigation updates when access to a type or command changes. If rebuilding the menu fails, the previous entries remain visible while the application retries on the next refresh. Commands still check current permissions when you run them.

The application manager receives a capability map during sign-in. PostgreSQL scopes it to the site, real account and effective user. Each persistent type uses its unsigned 16-bit metadata code. Each published command has an execute bit. The type and system masks use these values.

| Bit | Type operation | System operation |
| --- | --- | --- |
| 1 | View | All functions |
| 2 | Create | Delete marked objects |
| 4 | Edit | Find references |
| 8 | Mark for deletion | Recalculate totals |
| 16 | Delete | |
| 32 | Post | |
| 64 | Undo posting | |

The defaults follow published metadata and row-level security. Without a permissive `SELECT` policy on a persistent table, `a_capability_can_read` returns `false`, clearing the View bit (`0`) and hiding the object from navigation. A deletion mark requires the optional boolean standard field, permanent deletion is available for independent register records and objects with a BeforeDelete handler, and posting requires a document posting field. Recorder-owned registers support viewing. Hosted read-only policy also limits the projected actions. [How RLS drives navigation and initial list access](sql-triggers-and-rls.md#how-rls-drives-navigation-and-initial-list-access)

In the returned JSON, the optional `object_types` array lists the numeric type codes with an object-level policy. The manager checks those open forms when permissions change.

The sign-in and refresh responses keep the first three bits in `system` for clients that accept values up to 7. The optional `system_ext` carries the recalculation grant as bit 8. Older clients retain their existing commands. A server that omits this grant leaves recalculation unavailable. The configuration hook below uses the combined `system` mask.

A configuration can define `on_resolve_capabilities(ctx a_ctx, defaults jsonb)` in OnConfigurationPrePolicies and return a JSON object with `types`, `commands` and `system`. Start with the supplied defaults and clear bits using the same predicates as the write handlers. Omitted grants are denied. To apply a change in an open session, call `a_invalidate_capabilities()` in the same database transaction as the permission change. The manager checks the epoch every two seconds and on window focus. An unchanged check returns only the epoch.

For an individual record, `on_resolve_object_capabilities(ctx a_ctx, type_name text, object_ref uuid)` can return SQL NULL or a value such as `jsonb_build_object('mask',3,'reason','A later inventory has closed this warehouse.')`. PostgreSQL calls this hook after an authorized read or save. An open editor intersects that mask with the type grant. It preserves unsaved fields when rechecking permissions and uses the public reason for disabled actions. RLS and the write and delete handlers authorize each actual operation. The Warehouse template shares its stock and period predicates between both paths.

### Unavailable commands

Set `app_manager.Launcher$({show_unavailable_commands$: true})` to keep standard commands visible when a user can read a type but cannot change it. Read-only editors show disabled Save and applicable posting actions. Read-only lists show disabled Create or Add even when empty. A row restriction can disable Edit and Copy while leaving View and creation available. Explicit command lists, selection dialogs and restrictions on changing the row set still apply. The default preserves the existing visibility rules.

The option only affects presentation. Permission checks apply with either setting. For a small, fixed sample, `on_resolve_capabilities` can return `write_scopes`, which can map a type code to `{refs: [...], field: 15, values: [...]}`. Include only authorized writable references. Lists intersect this set with the current selection. The optional field is the numeric ID of a reference on the draft. Selecting a value outside the grant disables saving while leaving the field editable. The stored object's own capability mask still applies. Invalidate the capability epoch when assignments or the sample change. This projection is only for the interface. Database policies and handlers must check the old and new values.

## System menu

The Warehouse demo enables the ERP menu with `app_manager.Launcher$({system_menu$: true})`. Each site chooses its own shell. The empty template and public integration site use the default launcher.

**Copy link** and **Ctrl+F11** copy the selected list row or the open object's address. Recipients sign in with their own account. **Windows** lists the current tabs and can close the active tab, the others, or all of them. Home stays available and each edited form asks whether to save. **Settings** changes the theme or the navigation panel and resets saved list layouts and filters for the current configuration, site and user. **About** displays the installed TypeSer version and the configuration's publication counters.

Open the gear menu and choose **All functions** to search the site's forms, catalogs and registers by caption. Press **Enter** or double-click a result to open it. By default this works for signed-in users and anonymous visitors. The tree includes entries outside the navigation menu and respects the user's type permissions. PostgreSQL applies the site's row policies when a list or settings record opens. **Service → Find references** starts with the active saved object or the selected reference in a list. It offers an object chooser when there is no reference.

Administrators can open [Recalculate totals](registers-and-queries.md#recalculate-totals) from **Service** or **All functions → Standard**. Each path follows its own section switch. The system grant for recalculation is independent of the grant for deleting marked objects.

A section option set to `false` hides that section. Omitted sections are enabled when a site supplies the options object. The Windows section also requires visible form tabs. For example, a site can hide administration and add its own command.

```tsx
import {app_manager} from "typeser/app-manager"
import {demo_warehouse} from "./md"

const Manager = app_manager.Launcher$({
    system_menu$: {
        all_functions$: false,
        service$: false,
        extra_items$: [{
            title$: "Open warehouses",
            action$: manager$ => manager$.navigate_$!(manager$.route_for_$!(demo_warehouse)),
        }],
    },
})
```

The other section switches are `links$`, `windows$`, `settings$` and `about$`. An extra item can provide `available$(manager$)`. The button appears when at least one command is available. A custom header or frame can place the same menu by calling `take_system_menu_$()` once in its factory.

```tsx
header_factory$: ({take_system_menu_$}) => {
    const menu = take_system_menu_$()
    return () => <header>{menu}</header>
}
```

## Keyboard shortcuts

With two or more visible pages, tab into **All tabs** to open the list of pages. The up and down arrow keys move through it, Enter selects a page, and Escape returns focus. The same keys work in the application tab strip and inside forms.

Set `shortcut$` on a form command. Set it on a button to override that command for this occurrence. Use the key name from a browser keyboard event and the modifiers `ctrl$`, `shift$` and `alt$`.

```tsx
import {sys_ui_form_command, sys_ui_shortcut} from "typeser/ui-items"

const recalculate = sys_ui_form_command.adjust_value$({
    title$: "Recalculate",
    shortcut$: {key$: "F8"},
    action$: () => recalculateTotals(),
})
return <Recalculate$ command$={recalculate}
    shortcut$={sys_ui_shortcut.adjust_value$({ctrl$: true, key$: "F8"})}/>
```

In this example the button runs on Ctrl+F8. Its tooltip reads **Recalculate (Ctrl+F8)**, its menu entry shows **Ctrl+F8** in the right column and its accessible shortcut is `Control+F8`. An explicit `tooltip$` supplies the text before the shortcut.

| Keyboard focus | Standard actions |
| --- | --- |
| Object form | Ctrl+S saves. Ctrl+Enter saves and closes, or posts and closes a posting document. F5 rereads a saved object. F9 opens a copy. Escape closes the current form after its editor or popup has finished. |
| List or table | Ins creates a record or adds a row. F2 edits the current row. F9 copies it. Del toggles the optional deletion mark or removes a table row. Shift+Del requests permanent deletion where available. F5 refreshes a dynamic list. |
| Reference input | F4 opens the choice form with the field’s selection parameters. Shift+F4 opens the card for its current value. |
| Application shell | Ctrl+F11 copies the current link when the system menu enables links. Alt+Page Up and Alt+Page Down move between adjacent visible tabs. |

The focused editor handles its own keys first. A table receives commands while focus is inside it. Register a table with `form$.set_main_item_$(table)` to make its shortcuts available from sibling controls. An available form command takes precedence over a shell shortcut. An owner-locked dialog suspends its owner’s commands. A whole-interface lock also suspends shell shortcuts. Text inputs keep their native selection, clipboard and editing keys, including Delete and Insert.

When you type in a reference field, press **Escape** to close its suggestions. Press **Escape** again to restore the previous value, or choose **Undo input** in the suggestions. Other edits stay in the form.

While a dialog blocks its list, the list's close icon is disabled on the tab and in **All tabs**. Close the dialog to enable the icon again.

If you close a form while a reference or list field still needs a selection, **Keep editing** returns to the same field or table cell with your text intact. **Discard changes** closes the entire form without saving. The same question appears when switching sections would close the card. Saving and posting still require a valid selection.

## Standard object commands

Declare the optional document field `posted$: {role: attr_standard, type: sys_bool}` to enable **Post and close**, **Post** and **Cancel posting**. The standard field uses wire ID −10. Earlier documents can keep a standard `is_logged$` or a Boolean `posted$` with its existing positive field code. **Save** retains the posting state. A standard `is_deleted$` adds reversible deletion marks. Marking a posted document cancels posting and saves both changes in one transaction.

Deletion marks are optional on catalogs, documents and characteristic plans. Declare `is_deleted$: {role: attr_standard, type: sys_bool}` to let users mark records and include them in **Delete marked objects**. A type without that declaration can still hold a reference that blocks deletion. **All actions → Find references** shows the source record and field path, including row numbers inside nested tables.

In **System menu → Service**, an administrator can check all marked objects or a selection. Control shows dependencies and cycles. Clear or replace one occurrence, or edit a movement in its recorder, then repeat the check. Permanent deletion runs the configured `BeforeDelete` authorization and version checks for each object. An independent characteristic row protects its owner until the value is cleared or reassigned.

Catalogs and characteristic plans with standard `parent$` and `is_group$` get **Create group**. In a source tree, creation uses the selected folder or the selected item's parent. In a flat list it starts at the root. To supply a journal-specific default, set the list item's `on_create_object$` handler and initialize the typed draft there. The Warehouse journals use it for their document kind.

**Copy** (F9) opens a separate draft and copies the application fields and table rows. The number starts empty and a document receives the current date. The first save assigns the new reference. **Reread** (F5) reloads a saved object and asks before discarding edits. Press **Delete** to mark or unmark the selected object. **Shift+Delete** requests permanent deletion, which requires a successful server-side BeforeDelete check. The server protects predefined records and checks the submitted version. Application handlers own any rules for dependent records. Explicit form fields and list columns can still expose status for reporting.
