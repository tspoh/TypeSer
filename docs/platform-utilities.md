# Platform utilities

## Package entry points

Import public TypeSer APIs from `typeser` and its declared subpath exports:

| Entry point | Public exports |
| --- | --- |
| `typeser` | Metadata classes, attribute roles, system scalars, system enums and command handler types (`md_metadata`, `md_catalog`, `md_document`, `md_enum`, `md_string`, `md_number`, `md_temporal`, `md_boolean`, `md_memory_object`, `md_subsystem`, `md_site`, `md_trigger`, `md_command`, `attr_*`, `sys_*`, `CommandHandler$`, `CommandContext$`). |
| `typeser/types` | TypeScript specification, domain and wrapper helper types (`MdModelClassSpec`, `SpecFields`, `SpecStatic`, `SpecStaticFields`, `SpecStaticValues`, `SpecChildren`, `SpecValues`, `SpecTypes`, `SpecCommands`, `MdJsonInstance`, `RU`, `MU`, `U`, `BL`, `S`, `N`, `B`, `T`, and type-only re-exports of `attr_table_wrapper`, `attr_tree_wrapper`, `attr_list_wrapper`, `attr_type_list_wrapper`). |
| `typeser/tree-wrappers` | Runtime collection wrapper classes and types (`attr_table_wrapper`, `attr_tree_wrapper`, `attr_list_wrapper`, `attr_type_list_wrapper`, `Attr_list_item`, `Attr_list_value`). |
| `typeser/ref` | `Ref` and typed reference helpers (`isEmptyRef$`, `sameRef$`, `refGuid$`). Import `Ref` from `typeser/ref`, not from `typeser/types`. |
| `typeser/utils` | Dependency-free class, error and event helpers (`isSubtype$`, `isRegisterClass$`, `errorMessage$`, `listen$`, `stopEvent$`). |
| `typeser/commands` | Form command helpers (`formCommand$`, `standardObjectCommand$`, `confirmObjectAction$`, `withObjectCommandErrors$`). |
| `typeser/app-manager` | Application shell and launcher (`app_manager`). |
| `typeser/launcher` | Browser application bootstrap (`launchApp`). |
| `typeser/ui` | Form and UI event contract types (`FForm`, `Sys_ui_event`, `Sys_ui_command_event`, `RuntimeFormItem`, `inlineMaterializedFormItem$`). |
| `typeser/ui-items` | Materialized form controls, commands and shortcuts (`sys_ui_f_field_input`, `sys_ui_f_table_view`, `sys_ui_f_button`, `sys_ui_f_group_*`, `sys_ui_form_command`, `sys_ui_shortcut`). |
| `typeser/ui-enums` | UI layout, editing, selection and dialog enums (`ui_enum_*`). |
| `typeser/ui/decoration` | Materialized decoration control (`Decoration`). |
| `typeser/query/dynamic-view` | Dynamic View metadata and typed field-path helpers (`md_dynamic_view`, `dynamicViewFieldPaths$`). |
| `typeser/metadata/path` | Typed metadata path helpers. |
| `typeser/key-names` | Property-mangling-safe metadata key constants (`keyNames$`). |
| `typeser/spreadsheet` | Spreadsheet document, print template and XLSX APIs. |
| `typeser/styles/common.css`, `typeser/styles/corp.css` | Preload stylesheets imported by browser entry points. |
| `typeser/vite` | Vite configuration helpers (`typeSerSources`, `runtimeBuild`, `staticFrontPage`). |
| `typeser/tsconfig.json`, `typeser/env`, `typeser/local-runtime` | Consumer base TypeScript config, ambient global declarations (`__IS_DEV__`) and local runtime helpers. |

For table, tree and list field annotations in `md.tsx`, use `import type {attr_table_wrapper, attr_tree_wrapper, attr_list_wrapper, attr_type_list_wrapper} from "typeser/types"` (or import the runtime classes from `typeser/tree-wrappers` when instantiating or checking them at runtime).

**`src/platform/*` compatibility aliases:** `typeser/tsconfig.json` and `typeSerSources()` from `typeser/vite` map `src/platform/*` (and `src/auth/*`) to the same physical files inside `node_modules/typeser`, so existing or generated imports through `src/platform/*` preserve exact runtime class identity with `typeser/*`. Prefer the documented `typeser` and `typeser/*` entry points in new application code. Other `src/platform/*` modules that do not have a public package entry point (for example, low-level runtime helpers such as `src/platform/runtime/custom-trigger-runtime` or `src/platform/runtime/operation-messages`) are internal platform paths and are not part of the stable consumer API.

## Classes, errors and events

Use `isSubtype$(type, base)` when the base class itself is a valid match. It accepts an unknown or missing candidate. `isRegisterClass$` recognizes information, independent information, accumulation and turnover register classes, including their subclasses. Importing `typeser/utils` has no runtime dependencies.

```ts
import {md_catalog} from "typeser"
import {errorMessage$, isRegisterClass$, isSubtype$, listen$, stopEvent$} from "typeser/utils"

export function listKind(type: unknown) {
    if (isRegisterClass$(type)) return "Register"
    if (isSubtype$(type, md_catalog)) return "Catalog"
    return "Other"
}

export function bindCancel(button: HTMLButtonElement, cancel: () => void) {
    return listen$(button, "click", event => {
        stopEvent$(event)
        cancel()
    })
}

export function loadError(error: unknown) {
    return errorMessage$(error, "Could not load the document.")
}
```

Call the function returned by `listen$` when the control unmounts. It also accepts native listener options, including `signal`. `stopEvent$` prevents the default action and stops propagation for native and React events. `errorMessage$` returns an Error’s message, the supplied fallback for other thrown values, or their string representation when the fallback is omitted.

## Typed references

```ts
import type {md_persistent} from "typeser"
import {isEmptyRef$, refGuid$, sameRef$, type Ref} from "typeser/ref"

export function changedOwner(previous: Ref<md_persistent>, next?: Ref<md_persistent>) {
    if (isEmptyRef$(next) || sameRef$(previous, next)) return
    return refGuid$(next)
}
```

The helpers accept a reference or a persistent object, including a predefined value. `isEmptyRef$` accepts both absence and the empty reference of a specific type. `sameRef$` compares type and UUID. Two absent values compare equal. A typed empty reference keeps its own identity. `refGuid$` preserves its type-specific UUID and returns `undefined` for an absent value.

## Form commands

```ts
import {confirmObjectAction$, formCommand$, standardObjectCommand$, withObjectCommandErrors$} from "typeser/commands"

export function documentCommands(owner: object, post: () => Promise<void>, close: () => void) {
    const postCommand = formCommand$("Post", () => withObjectCommandErrors$(owner, async () => {
        if (await confirmObjectAction$(owner, "Post this document?", "Post document")) await post()
    }), {modifies_stored_data$: true})
    return [postCommand, standardObjectCommand$("Close", close, "Escape")]
}
```

Pass the returned command to a button’s `command$`. `formCommand$` materializes its title, action and typed options. `standardObjectCommand$` also accepts a shortcut string and an optional fourth argument to place the command only in **All actions**. `withObjectCommandErrors$` returns the action’s result on success. On rejection it opens a dialog owned by the form showing `Error.message` and returns `false`. To inspect server-side `d:` database diagnostics when `a_auth_user.debug` is enabled, see [Diagnosing database errors](sql-triggers-and-rls.md#diagnosing-database-errors). [Configuration commands and shortcuts](commands-and-shortcuts.md)
