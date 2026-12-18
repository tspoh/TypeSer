# Metadata-first onboarding

Author a new TypeSer configuration directly from TypeScript metadata in a consumer npm project without writing custom business forms, write triggers, registers or demo data. Standard list, choice and object forms are generated at runtime from your metadata declarations.

## Consumer project layout

A consumer project installed from the `typeser` npm package (either via `npm create typeser` or configured manually) uses only the `typeser` CLI and your project's own files:

| Path | Role |
| --- | --- |
| `package.json` | Declares `typeser` (and `@typeser/java-host` in binary host mode) and scripts such as `dev` (`typeser dev`), `typecheck` (`tsc --noEmit`), `build`, `save:ts`, `save:sites` and `save:pg`. |
| `tsconfig.json` | Extends `typeser/tsconfig.json` and includes `md.tsx`, `md-forms.tsx`, `forms`, `app` and `sites` under the configuration root. |
| `typeser-apps.json` | Version 1 registry defining `environments.dev`, the schema entry (`sourcePath`, `authOrigin`) and the `<schema>.dba`, `<schema>.auth` and `<schema>.app` applications. |
| `md.tsx` | Canonical metadata root extending `md_metadata`, `app_site`, `app_user`, the single `trigger` container and your domain types. |
| `md-forms.tsx` | Form index exporting `forms`, including at least the site's Home form. |
| `forms/` | Contains the site's mandatory `Home` form (`main_home_form$: true`). |
| `app/` | Browser entry point importing `configuration`, `forms`, `typeser/launcher` and `typeser/app-manager`. |
| `triggers/` | Managed `.sql` files imported with `?raw` into `md.tsx`. |

In projects created by `npm create typeser`, the configuration root lives at `solutions/<schema>/`. In a manual single-configuration project, `sourcePath` may be `"."` beside `package.json`. [Package entry points](platform-utilities.md#package-entry-points) · [Install the platform and its matching Java host](source-authoring.md#install-the-platform-and-its-matching-java-host)

## Declare the metadata model

Keep the canonical model inside the `/*<<MD*/ … /*MD>>*/` block in `md.tsx`:

- **Root and sites:** List every top-level configuration class in the root's `children$`. Define application sites in `app_site` (extending `md_site`, with `admin$` at `ref$: 1` and `app$` at `ref$: 2`). Assign every domain type and form that belongs in the client UI via `sites$: [app_site.app$]`. Every scalar, reference target, union member or row type referenced by a site type must also be assigned to that site. [Site projection dependency contracts](source-authoring.md#site-projection-dependency-contracts)
- **Subsystems:** Declare a class extending `md_subsystem` with `values$` entries (nesting subsections with `parent$`) and assign objects through `sub_system$`. Select **Icon** on a subsystem in the configurator or set its `picture$` to a [bundled icon name](../src/platform/metadata/subsystem-pictures.ts), such as `"book-open-outline"`. Each level has its own choice. **Default** keeps the tree icon in the application menu. The configurator offers the full offline palette. For a site with literal `picture$` names, the production build includes just the selected subsystem icons. A computed icon name keeps the full palette available.
- **Stable numeric codes:** Every configuration class, non-standard field and trigger value has a positive integer `code$` (`app_user` reserves `code$: 1`; ordinary configuration classes allocate above `100`). Use draft `code$: 0` for newly authored classes, fields and triggers — **Save to TS** allocates permanent positive codes automatically. Preserve positive codes across renames.
- **Mandatory declarations:**
  - Every application site requires one Home form (`main_home_form$: true`, `sites$: [app_site.app$]`) exported from `md-forms.tsx`.
  - Every `md_enum` must explicitly declare standard `description$` (`{role: attr_standard, type: sys_string100}`) in `instanceFields$`. Likewise, `md_catalog` and `md_characteristic_type_plan` require `description$`, and `md_document` requires `code$` and `date$`. Leaving a required standard field undeclared causes the configurator loader to add it in memory and mark the metadata tree dirty.

```ts
/*<<MD*/
import {
    attr_ref, attr_standard, md_catalog, md_enum, md_metadata, md_site,
    md_subsystem, md_trigger, sys_include_in_interface, sys_string100, sys_trigger_type,
} from "typeser";
import type {MdModelClassSpec, SpecFields, SpecStaticValues, SpecValues} from "typeser/types";
import type {Ref} from "typeser/ref";
import initialize_handler$ from "./triggers/initialize-on_configuration_saved.sql?raw";
import allow_local_substitution_handler$ from "./triggers/allow_local_substitution-on_user_request.sql?raw";
import supplier$read_handler$ from "./triggers/supplier$read-rls_select_permissive.sql?raw";
import supplier_status$read_handler$ from "./triggers/supplier_status$read-rls_select_permissive.sql?raw";

export type Configuration = typeof configuration;
export class configuration extends md_metadata {
    static spec_$: MdModelClassSpec<Configuration> = {
        staticFieldValues$: () => ({code$: 101, description$: "My application"} as const satisfies SpecStaticValues<Configuration>),
        children$: () => [app_site, app_user, app_subsystems, supplier_status, supplier, trigger],
    } as const satisfies MdModelClassSpec<Configuration>;
}

export type App_site = typeof app_site;
export class app_site extends md_site {
    declare static readonly admin$: app_site;
    declare static readonly app$: app_site;
    static spec_$: MdModelClassSpec<App_site> = {
        staticFieldValues$: () => ({code$: 102, description$: "Sites"} as const satisfies SpecStaticValues<App_site>),
        values$: () => ({admin$: {ref$: 1, description$: "Configurator"}, app$: {ref$: 2, description$: "Application"}} as const satisfies SpecValues<App_site>),
    } as const satisfies MdModelClassSpec<App_site>;
}

export type App_user = typeof app_user;
export class app_user extends md_catalog {
    declare description$: string;
    static spec_$: MdModelClassSpec<App_user> = {
        staticFieldValues$: () => ({code$: 1, description$: "Application user", sites$: [], include_in_interface$: sys_include_in_interface.no$} as const satisfies SpecStaticValues<App_user>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<App_user>),
    } as const satisfies MdModelClassSpec<App_user>;
}

export type App_subsystems = typeof app_subsystems;
export class app_subsystems extends md_subsystem {
    declare static readonly directory$: app_subsystems;
    static spec_$: MdModelClassSpec<App_subsystems> = {
        staticFieldValues$: () => ({code$: 0, description$: "Subsystems"} as const satisfies SpecStaticValues<App_subsystems>),
        values$: () => ({directory$: {description$: "Directory", navigation_text$: "Suppliers and reference lists", picture$: "book-open-outline"}} as const satisfies SpecValues<App_subsystems>),
    } as const satisfies MdModelClassSpec<App_subsystems>;
}

export type Supplier_status = typeof supplier_status;
export class supplier_status extends md_enum {
    declare static readonly active$: supplier_status;
    declare static readonly archived$: supplier_status;
    declare description$: string;
    static spec_$: MdModelClassSpec<Supplier_status> = {
        staticFieldValues$: () => ({code$: 0, description$: "Supplier status", sites$: [app_site.app$]} as const satisfies SpecStaticValues<Supplier_status>),
        instanceFields$: () => ({description$: {role: attr_standard, type: sys_string100}} as const satisfies SpecFields<Supplier_status>),
        values$: () => ({
            active$: {ref$: 1, description$: "Active"},
            archived$: {ref$: 2, description$: "Archived"},
        } as const satisfies SpecValues<Supplier_status>),
    } as const satisfies MdModelClassSpec<Supplier_status>;
}

export type Supplier = typeof supplier;
export class supplier extends md_catalog {
    declare description$: string;
    declare status$: Ref<supplier_status>;
    static spec_$: MdModelClassSpec<Supplier> = {
        staticFieldValues$: () => ({
            code$: 0, description$: "Suppliers",
            sites$: [app_site.app$],
            sub_system$: app_subsystems.directory$,
            include_in_interface$: sys_include_in_interface.yes$,
        } as const satisfies SpecStaticValues<Supplier>),
        instanceFields$: () => ({
            description$: {role: attr_standard, type: sys_string100},
            status$: {role: attr_ref, type: supplier_status, code$: 0, description$: "Status"},
        } as const satisfies SpecFields<Supplier>),
    } as const satisfies MdModelClassSpec<Supplier>;
}

export type Trigger = typeof trigger;
export class trigger extends md_trigger {
    declare static readonly initialize$: trigger;
    declare static readonly allow_local_substitution$: trigger;
    declare static readonly supplier$read$: trigger;
    declare static readonly supplier_status$read$: trigger;
    static spec_$: MdModelClassSpec<Trigger> = {
        staticFieldValues$: () => ({code$: 103, description$: "Configuration triggers"} as const satisfies SpecStaticValues<Trigger>),
        values$: () => ({
            initialize$: {code$: 1, trigger_type$: sys_trigger_type.on_configuration_saved$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? initialize_handler$ : ""},
            allow_local_substitution$: {code$: 2, trigger_type$: sys_trigger_type.on_user_request$, event_source$: [], sites$: [], handler$: __IS_DEV__ ? allow_local_substitution_handler$ : ""},
            supplier$read$: {code$: 0, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [supplier], sites$: [], handler$: __IS_DEV__ ? supplier$read_handler$ : ""},
            supplier_status$read$: {code$: 0, trigger_type$: sys_trigger_type.rls_select_permissive$, event_source$: [supplier_status], sites$: [], handler$: __IS_DEV__ ? supplier_status$read_handler$ : ""},
        } as const satisfies SpecValues<Trigger>),
    } as const satisfies MdModelClassSpec<Trigger>;
}
/*MD>>*/
```

Create `triggers/supplier$read-rls_select_permissive.sql` and `triggers/supplier_status$read-rls_select_permissive.sql` **before** adding their `?raw` imports, and give each file a starter managed header block and local development policy body:

```sql
--<<MD
--MD>>
USING (true);
```

Keep the `--<<MD` / `--MD>>` markers in any existing SQL handler file so the first `save-to-ts` can populate the managed header block (an empty existing file has zero managed blocks and fails header replacement). `USING (true);` is only a local development baseline for verifying navigation and empty lists; replace it with real access predicates before exposing data. [Troubleshooting](operations.md#troubleshooting)

## Standard list and object roles without custom forms

You do not need to author custom list, choice or object forms to browse and edit persistent types. When a `md_catalog`, `md_document` or `md_independent_info_register` has no custom form assigned for a role, TypeSer builds its standard list, picker and object editor automatically from its published metadata fields, labels and validation rules.

To make a type appear in the navigation menu and open its standard list, it needs:

1. `sites$` containing the application site (for example `app_site.app$`) and `include_in_interface$: sys_include_in_interface.yes$` (plus `sub_system$` to place it in a navigation section).
2. A permissive `SELECT` RLS policy in `trigger` targeting that type. Without a read policy, PostgreSQL returns View capability `0` and hides the object from navigation, leaving only **Home**. [How RLS drives navigation and initial list access](sql-triggers-and-rls.md#how-rls-drives-navigation-and-initial-list-access)

Demo data, custom write triggers, registers and custom forms are **not** required at this stage — you can add them incrementally after the schema, site projection and read access are verified.

## Verify from a consumer project

Start in the project root with the registered schema from `typeser-apps.json` in place of `my_schema`. These checks work with installed dependencies alone. On older versions, check `npm exec -- typeser --help` and omit `check-model` if unavailable.

```sh
npm run typecheck
npm exec -- typeser check-model dev my_schema --json
```

For `invalid`, fix the source. For `failed`, resolve the reported problem before continuing. A draft such as `supplier.code$: 0` or a pending managed import returns `needs_completion` and exit code 1. Review the files and complete the editable sources with `save:ts`. [Scope of the check](source-authoring.md#run-from-node)

After local setup, start `npm run dev` in another terminal. It starts the managed database if configured, the Java host and Vite servers, and prints the site URLs. In a manual setup, `npm exec -- typeser host dev` starts only Java. Start the application's Vite server separately on the registered entry point for browser verification.

Run the required source saves, then check the generated changes and target before requesting publication approval.

```sh
npm run save:ts
npm run save:sites
npm exec -- typeser check-model dev my_schema --json
npm run typecheck
npm run save:pg -- --dry-run
```

If your `package.json` does not define the `save:*` helper scripts, run the installed CLI directly with your registered schema name in place of `my_schema`:

```sh
npm exec -- typeser save-to-ts dev my_schema
npm exec -- typeser save-sites dev my_schema
npm exec -- typeser check-model dev my_schema --json
npm run typecheck
npm exec -- typeser save-to-pg dev my_schema --dry-run
```

The dry run only shows the target. Review the diff and require passing checks. With explicit approval, run `npm run save:pg` or `npm exec -- typeser save-to-pg dev my_schema` once.

1. **Draft code allocation:** `save-to-ts` replaces every draft `code$: 0` with stable positive codes and regenerates managed SQL headers under `triggers/`.
2. **Site projection:** Inspect the generated `sites/app$/md.tsx` and confirm the second `npm run typecheck` succeeds with no missing-type errors.
3. **Database publication:** Confirm `publication_outcome: committed`. Review any synchronized Dynamic View sources and repeat the model and type checks if files changed. Stop on errors and determine the outcome before considering another publication.
4. **Live navigation and standard lists:** Open the application URL printed by `npm run dev` / `npm exec -- typeser dev` (such as `http://localhost:<port>/?token=1`, or the matching Java dev proxy port when running `typeser host dev` together with a separate Vite dev server), confirm **Directory → Suppliers** appears in navigation, and open the empty standard list without console or database errors.

Next steps: [Source blocks and publication](source-authoring.md) · [Model and types](architecture.md) · [SQL triggers and row-level security](sql-triggers-and-rls.md)
