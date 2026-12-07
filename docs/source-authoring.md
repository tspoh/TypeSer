# Source blocks and publication

Form code can import typed helpers for class checks, reference comparison, event cleanup and commands. [Platform utilities](platform-utilities.md)

Develop against the canonical configuration, such as `solutions.demo/demo_typeser/`. The development configurator loads these sources. The demo application and integration site load their generated projections under `sites/`. The authoring Java host needs write access to the application's source directory to save or regenerate those files. [Demo entry point](../solutions.demo/demo_typeser/app/main.tsx)

Print templates are versioned configuration assets. The Warehouse example includes original templates, a batch data operation, and a printable stock report. [Spreadsheet documents and printing](spreadsheet-documents.md)

## Three ways to work with TypeSer

| Role | Working source | How updates reach it |
| --- | --- | --- |
| Platform author developing an application | The public TypeSer checkout and an independently versioned application under `solutions/` | A local `file:../..` dependency lets Vite read platform and application TypeScript together. |
| Application developer | An application repository containing its registry, configuration, forms, SQL handlers and any Java modules | npm installs a version of `typeser` in `node_modules/`, including platform code, SQL and both example configurations. |
| Platform contributor | A clone or fork of the public checkout with `src/`, `scripts/` and `solutions.demo/` | Develop against the source, run the relevant checks and submit a pull request. [Contributing](https://github.com/tspoh/TypeSer/blob/main/CONTRIBUTING.md) |

The one-time initializer creates the writable configuration, registry and Maven project from the installed platform archive. It prompts for tool paths and database settings. For a new cluster it runs the platform bootstrap and first Save to PG. `npm run dev` then starts the project database, host, configurator, authentication site and application. Subsequent platform upgrades use the application's `typeser` dependency. [Try the local initializer](https://github.com/tspoh/TypeSer/blob/main/packages/create-typeser/README.md)

## Keep a configuration portable

The registry owns the PostgreSQL schema and the configuration's source directory. Use relative imports between configuration modules. Platform imports can use the `src/platform/` alias. Both template and solution directories sit two levels below the checkout root, so relative imports into `src/` also resolve after copying. In SQL handlers, reference local tables, types and routines without a schema qualifier. Use `current_schema()` when you need the actual schema name. Save to PG receives it from the signed-in application entry. Save Sites adjusts relative imports for the depth of the generated files.

Copying a template or renaming its deployment keeps the same metadata codes, type names and predefined references. Only registry settings change. Renaming an already published database schema also requires an explicit database operation to preserve its data, registrations and stored routine search paths. [Copy a template](operations.md#add-a-configuration)

### Develop the browser application against a local TypeSer package

The root `package.json` defines the `typeser` platform package. The blank application has its own `package.json` with `"typeser": "file:../.."` in `dependencies`. npm resolves that path from the application's directory to the platform checkout. [Platform manifest](../package.json) · [Application manifest](../solutions.demo/empty_template/package.json)

```text
TypeSer/
  package.json                       name: typeser
  src/platform/
  solutions.demo/empty_template/
    package.json                     dependencies.typeser: file:../..
    tsconfig.json
    vite.config.mjs
    md.tsx                           catalogs, documents and other metadata
    md-forms.tsx                     form index
    forms/
    triggers/
    app/                             browser entry
```

Run these commands from the checkout root. npm installs the blank application as a workspace and links its TypeSer dependency. `npm ls` shows the link and its destination.

```sh
npm ci
npm ls typeser --workspace=typeser-empty-template
npm run typecheck --workspace=typeser-empty-template
npm run build --workspace=typeser-empty-template
```

To develop a private application, copy the template to `TypeSer/solutions/my-app/` and run `npm install --no-install-links` there. The same relative dependency points to the platform checkout. If the application lives next to the TypeSer checkout instead, run `npm install --no-install-links ../TypeSer` from the application directory to record its actual path. The platform's `.gitignore` excludes the separate `solutions/` repository. After V2 is published to npm, installing a released version writes a version requirement in the same `dependencies.typeser` field. [Publishing with two repositories](operations.md#git-revisions-for-a-site-publication)

From the application directory, `npm run dev` starts Vite and `npm run build` builds the browser client. The template imports its application manager from `typeser/app-manager`. Metadata can import from `typeser`, specification types from `typeser/types`, collection wrappers from `typeser/tree-wrappers`, and `Ref` from `typeser/ref`. Existing `src/platform/*` imports resolve to the same files and share class identity. [Package entry points](platform-utilities.md#package-entry-points) · [Vite config](../solutions.demo/empty_template/vite.config.mjs) · [TypeScript config](../solutions.demo/empty_template/tsconfig.json) · [Run the application host](#install-the-platform-and-its-matching-java-host)

With the local link, saving a platform or application source file updates the running page. Vite transforms the imported source into JavaScript as the browser requests it. For a distribution check, install the archive produced by `npm run pack:release` in place of the link and build the same application. The archive contains a snapshot of the platform sources. [Vite linked dependencies](https://vite.dev/guide/dep-pre-bundling.html#monorepos-and-linked-dependencies)

### Install the platform and its matching Java host

The `typeser` package installs TypeScript, Java sources and resources, Maven build definitions, bootstrap and runtime SQL, and the configuration save commands under `node_modules/typeser/`. For binary mode the initializer also installs `@typeser/java-host` at the exact version declared in `typeser/package.json` under `typeserHost`. The same version supplies `solutions.demo/empty_template/`, `solutions.demo/demo_typeser/` and their example registry in `common-resources/typeser-demo-apps.json`. Use these installed examples as references. To customize one, copy its configuration into the application and register the writable copy there. Installing a new archive updates the dependency and its lockfile entry. Database publication is an explicit operation.

To prepare a release archive, run `npm ci` and `npm run pack:release` in the platform checkout with Node.js. To prepare a local binary host, run `npm run pack:host` with Maven and a JDK that supports Java 21. In the application directory, install the resulting file and inspect the registered target. The example uses a local archive and a registry with a Spring profile named `dev`. [Prepare a platform release](https://github.com/tspoh/TypeSer/blob/main/CONTRIBUTING.md#prepare-the-npm-release)

```sh
npm install ../TypeSer/.local/npm-release/typeser-2.0.1.tgz ../TypeSer/.local/npm-release/typeser-java-host-2.0.1.tgz
npm exec -- typeser host dev --dry-run
```

Place a version 1 `typeser-apps.json` beside the application's `package.json`. Set the schema's `sourcePath` to `"."` when `md.tsx` and `md-forms.tsx` are in this directory. Set each site's `sourcePath` to its own directory, such as `app` or `dba`. A configuration that declares its own storage supplies `sql/0100-storage.sql` in its source directory. The host finds the platform bootstrap and runtime SQL in its installed package. [Registry fields and bundled examples](../common-resources/typeser-demo-apps.json)

With JDK 21–26 available, PostgreSQL prepared for this application and connection settings in the application's `secrets/dev-secrets.json`, start the host from the application directory. In another terminal, use the schema key from your registry in place of `my_schema`. The authoring commands use the application's Vite installation and the registered DBA entry. [Dev settings template](https://github.com/tspoh/TypeSer/blob/main/dev-secrets.example.json) · [Save operations](#run-from-node)

```sh
npm exec -- typeser host dev
```

```sh
npm exec -- typeser save-to-pg dev my_schema --dry-run
npm exec -- typeser save-to-ts dev my_schema
npm exec -- typeser save-sites dev my_schema
npm exec -- typeser save-to-pg dev my_schema
```

For an update, stop the running host, install the next archive in the same application and start the host again. Java checks `typeserHost` against the host build stamp before loading platform SQL. When upgrading a project that used the bundled 2.0.0 JAR, add the matching `@typeser/java-host` dependency alongside `typeser` in the same install. For subsequent updates keep that dependency at the version requested by the platform. When developing against a local link, build the host with `npm run build:host` after Java changes and rebuild the Node save CLI with `npm run build:package-tools` after changes to that tool. Ordinary browser TypeScript edits use Vite directly. Site bundle deployment still uses the checkout publisher. [Site publication](operations.md#git-revisions-for-a-site-publication)

### Add a Java module to an application

In source mode the initializer creates `java/pom.xml` and the Maven Wrapper. Add Java classes under `java/src/main/java/` and Spring registrations under `java/src/main/resources/`. The next `npm run dev` compiles both source trees and launches `p.App` from the classpath. TypeScript and runtime SQL edits reuse the previous compilation. Maven dependencies use the normal local repository. Compiler outputs, launch arguments and build metadata live in the application’s `.local/java-host/`. Stop the host before removing this cache.

In binary mode the initializer creates the application's module `java/pom.xml` with an artifact ID derived from the project name. Create `java/src/main/java/` when adding your first Java source. For an application set up by hand, copy `node_modules/typeser/src/maven/application-pom.xml` once and choose your artifact ID. The Maven parent points to `../node_modules/typeser/src/maven/parent.xml`, so the host and the application module share the Java release and Spring Boot dependency management. In a workspace that hoists dependencies, set the relative path to the installed parent. [Application POM template](../src/maven/application-pom.xml) · [Shared parent](../src/maven/parent.xml)

In binary mode, run `mvn package` in `java/` to build `java/target/<artifactId>.jar`. Put the module's own dependencies in its POM. For a Spring extension, register the fully qualified `@AutoConfiguration` class in `java/src/main/resources/META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`.

List the library and any additional runtime JARs under the registry **environment key** in the application's `package.json`. Paths are relative to the application directory. For example, the shipping module below uses a separate carrier SDK.

```json
{
  "typeser": {
    "javaModules": {
      "dev": ["java/target/application-module.jar", "java/target/lib/carrier-sdk.jar"]
    }
  }
}
```

Restart `npm exec -- typeser host dev` to load the selected JARs into the host process. Rebuilding the shipping module only requires its own Maven project. If it imports TypeSer Java classes, extract `BOOT-INF/classes/` from the installed host JAR into the module's build directory and put that directory on its compile-time classpath. The running host supplies those classes. The package test compiles a module this way and starts it against two versions of the host. [Extension source](https://github.com/tspoh/TypeSer/blob/main/src/test/launcher/package-fixture/PackageProbe.java) · [Build and update test](https://github.com/tspoh/TypeSer/blob/main/src/test/launcher/check-package-runtime.mjs)

## Which part of a file do I edit?

| File | Managed by the generator | Maintained by the developer |
| --- | --- | --- |
| `md.tsx` | One `/*<<MD*/ … /*MD>>*/` block for metadata imports, classes and specifications | Change the model in the configurator, or edit the canonical declaration and reload it before generating |
| `forms/<form-class>.tsx` | Two ordered blocks. The first owns generated imports. The second owns the form class, its specification and its render binding. | Custom imports, `FormJSX`, helpers and commands outside the blocks |
| `md-forms.tsx` | One block importing and exporting the form class tokens | Add or register the form in the configurator so the index is regenerated |
| `triggers/*.sql` | The `--<<MD` to `--MD>>` header identifies the hook and, where applicable, declares its signature | The handler body after the marker contains application rules |
| `sites/<site>/` | Site-specific metadata, form index and form copies built by **Save Sites** | Change the canonical inputs and regenerate the site |

For example, the empty Home keeps `import {Decoration}` in its custom import section and `FormJSX` after the second closing marker. Edits there survive **Save to TS** and are carried into the generated site. Keep the marker pairs and their order intact. [Canonical Home](../solutions.demo/empty_template/forms/empty_home.tsx) · [Form index](../solutions.demo/empty_template/md-forms.tsx) · [SQL handler with a managed header](../solutions.demo/demo_typeser/triggers/demo_stock_document$prepare-before_write.sql)

### Predefined values on a site

Platform and application enumerations expose their declared descriptions and value captions in production. A site keeps the declaration order of each enumeration that it uses. An input field can display, filter and select those values locally.

For a catalog or characteristic type plan, declare each predefined member and its initial fields in the canonical `md.tsx`. **Save to PG** uses those fields when it inserts the record. A later publication keeps the user's edits to the name and business fields while maintaining the predefined member's identity. An enumeration's caption continues to follow the configuration. Settings use their declared defaults when the singleton is first created.

**Save Sites** writes only the member name and `ref$` for predefined catalogs, characteristic type plans and settings. A form or list filter that displays a catalog or characteristic reference obtains its current presentation under the user's database permissions. To read business fields, load the object with `get_object_$()` or query the field explicitly.

### Site projection dependency contracts

When projecting a site into `sites/<site>/md.tsx`, every configuration-owned dependency reachable from that site must be available on the same site:

- **Direct type dependencies:** Any custom scalar (`md_string`, `md_number`, `md_temporal`, `md_boolean`), reference target (`md_catalog`, `md_document`, `md_enum`, `md_characteristic_type_plan`), union member of an `md_union` / `md_scalar_ref_union`, or tabular-section row type (`md_memory_object`) used by an object or form on a site must either list that site in its `sites$` or reuse a contract stub already projected onto that site as described below (system types with `code$ < 0` and shared scalars are always available). See also [Row types and Memory Objects ownership](architecture.md#row-types-and-memory-objects-ownership) and [String lengths and index budgets](architecture.md#string-lengths-and-index-budgets).
- **`app_user` and public `CustomTrigger` output contracts:** `app_user` is projected onto every site. Types referenced through `app_user` fields or through a projected `CustomTrigger`'s `out_type$` are emitted as identity-only contract stubs (`static readonly reference_only_$ = true as const`, `code$` and scalar qualifiers, without fields, predefined values or commands on persistent targets) when they are not otherwise assigned to that site. Other fields (`Ref<T>`), `in_type$` payloads and `md_ref_union` / `md_scalar_ref_union` members on the same site may reuse that projected contract stub as a typed reference identity (for example, passing `ref_guid_$` or predefined `Ref<T>` values). Because persistent contract stubs omit their own fields and full metadata, code on that site cannot read `T`'s own fields, and `T` cannot serve as a form `owner$`, template `owner$`, or Dynamic View table/field source unless `T` is explicitly assigned to the site in `sites$`.
- **Excluded items when targets are outside the site:** **Save Sites** omits `md_command` entries whose owner, `parameter_types$`, `creation_target$`, `list_target$` or `custom_trigger$` is unavailable on that site; `CustomTrigger` or API operations whose `in_type$` or `out_type$` is missing from the site; `characteristic_string_types$` entries whose string type is not on the site; and `md_subsystem` branches with no visible items on the site.
- **Preflight and verification:** **Save Sites** validates every site's dependency graph (including Dynamic View fields and form owners) before clearing or writing any `sites/<site>/` file and fails with `Site <site>: <owner>.<location> references <target> - missing` if any dependency lacks site membership. After editing canonical `md.tsx` or forms, always re-run **Save Sites** followed by `npm run typecheck` to keep `sites/<site>/md.tsx` synchronized and catch missing references (`TS2304`) in custom form code even when Vite has not executed lazy callbacks.

## Run from Node

Every save CLI invocation bundles canonical `md.tsx` and `md-forms.tsx` in memory, opens a fresh local DBA session as `1@localhost` through the registered DBA origin, runs the requested operation with the same Java access and source-write rules as the Configurator, and closes the session — without a browser or Vite dev server.

Use the command form that matches your workspace:

**Consumer application project (installed from npm `typeser`):**

`scripts/typeser.mjs` exists only in a platform checkout. In a consumer project, run the `package.json` scripts created by the initializer or invoke the installed `typeser` binary via `npm exec`:

```sh
npm run save:ts
npm run save:sites
npm run save:pg
```

Or explicitly with an environment and registered schema (for example `dev` and `my_schema`):

```sh
npm exec -- typeser save-to-pg dev my_schema --dry-run
npm exec -- typeser save-to-ts dev my_schema
npm exec -- typeser save-sites dev my_schema
npm exec -- typeser save-to-pg dev my_schema
```

**Platform checkout (working inside the TypeSer source repository):**

Install dependencies with `npm ci` and start the local authoring Java host against its prepared PostgreSQL database, then run from the checkout root: [Run the Java host from an IDE](operations.md#run-java-from-an-ide)

```sh
node scripts/typeser.mjs save-to-pg dev demo_typeser --dry-run
node scripts/typeser.mjs save-to-ts dev demo_typeser
node scripts/typeser.mjs save-sites dev demo_typeser
node scripts/typeser.mjs save-to-pg dev demo_typeser
```

Run the operations your change requires and check each exit status. Every invocation reads fresh source files from disk. Save any unsaved editor work before switching to the CLI. A draft that exists in an open Configurator must first be saved from that Configurator. In a platform checkout, after direct TypeScript edits with new draft codes, you can also run `node scripts/typeser.mjs tool complete-metadata-source <source-directory>/md.tsx --write` and repeat with `--check` before loading the model (in a consumer project, run `save-to-ts` to allocate draft `code$: 0` values).

The CLI identifies the configuration by its exported subclass of `md_metadata`. Its class name can differ from both the registered schema and the source directory. Custom form modules can import TSX, styles and raw SQL. Keep code that accesses the DOM inside a render, event handler or effect. Node evaluates the form modules to load their classes and never mounts the forms.

| Command | Effect and result |
| --- | --- |
| `save-to-ts` | Validates the model with the configurator's field rules, allocates draft `code$: 0` values, normalizes missing mandatory standard fields, and completes the controlled source write. Reports written, created and renamed counts. |
| `save-sites` | Validates [site projection dependencies](#site-projection-dependency-contracts) and writes the assigned types, forms and commands to each site’s isolated `sites/<site>/` projection. Follow with `npm run typecheck` to verify custom form references. The site build produces its own browser bundle and excludes server SQL. Edit canonical sources and regenerate. |
| `save-to-pg` | Matches tables and columns by stable numeric codes and renames them in place. Structural changes copy and convert rows in shadow tables, check constraints and rebuild affected register totals and slices in one transaction. Publication also synchronizes returned Dynamic View fields to TypeScript. Success reports `publication_outcome: committed` and the synchronized view count. |

`--dry-run` prints the registry selection without signing in, generating files or publishing. The dev host and CLI use the checkout's local deploy-token settings. Other local authoring environments use `TYPESER_DEPLOY_TOKEN`. A nonzero exit stops the sequence. If PG reports a committed outcome followed by a snapshot or TS synchronization failure, reconcile that step before issuing another publication. For `commit_unknown`, check the server's publication state before retrying.

The Warehouse template includes its canonical sources and three runtime site projections. Publish the registered configuration once with `save-to-pg`, then start its dev sites. After a form edit, regenerate the projections with `save-sites`. In a hosted environment, the separate `publish <environment> --configuration <schema>` operation uploads bundles for the committed PG version. If only site publication was interrupted, resume the pending sites against that version. [Site publication](operations.md#git-revisions-for-a-site-publication)

### Clean-tree and save diagnostics

| Message or symptom | Cause | Where to inspect | Fix |
| --- | --- | --- | --- |
| `Expected a clean tree from the configuration sources` | The configurator loader had to mutate the model in memory — most often because a mandatory standard field is missing (for example `md_enum` without explicit `description$: {role: attr_standard, type: sys_string100}`, `md_catalog` without `description$`, or `md_document` without `code$`/`date$`). | The owner and field names listed in the error message, in canonical `md.tsx`. | Declare the missing standard field explicitly in `instanceFields$` (or run `save-to-ts` first so it writes the normalized mandatory standard fields), then re-run `save-sites` / `save-to-pg`. |
| Missing or duplicate `code$` or `ref$` | A handwritten class, field or trigger has an invalid/colliding `code$`, or two predefined entries share a `ref$`. | The named class, field or `values$` entry in `md.tsx`. | Set new drafts to `code$: 0` and run `save-to-ts` (or in a checkout, `complete-metadata-source --write` and `--check`); keep positive codes and predefined `ref$` values unique and stable. |
| Representation or additional-ordering index exceeds `2400 bytes` / `32 keys` | Declared string lengths or combined representation fields exceed the worst-case B-tree key budget. | The reported owner type and its `included_in_representation$` / `indexing$` fields in `md.tsx`. | Shorten the bounded presentation string `length$` (see [String lengths and index budgets](architecture.md#string-lengths-and-index-budgets)) or move long text to an unbounded field with `indexing$: sys_field_indexing.no$`. |
| `Trigger class must be named "trigger"`, `Configuration has more than one trigger class`, invalid `event_source$`, or SQL header error | Multiple `md_trigger` subclasses, wrong container class name, mismatched `event_source$`, or a broken `--<<MD … --MD>>` block. | `class trigger extends md_trigger` in `md.tsx` and the corresponding `triggers/*.sql` file. | Consolidate all triggers and RLS policies into one `class trigger extends md_trigger`, match `event_source$` to the single persistent owner (empty for global triggers), and restore the managed `--<<MD … --MD>>` header. |
| `Site <site>: … references … - missing` or `TS2304` in `sites/<site>/md.tsx` | A type or form assigned to a site references a custom scalar, target type, union member or row type omitted from that site's `sites$`, or site files are stale after a canonical edit. | The named owner/field and referenced class in `md.tsx`, plus `sites/<site>/md.tsx`. | Add the target site to the referenced class's `sites$`, re-run `save-sites`, and verify with `npm run typecheck`. |
| CLI ignores live Configurator edits (or Configurator shows stale metadata) | The source CLI reads files directly from disk and requires a clean tree; it does not see unsaved in-memory browser drafts. | Open Configurator tab vs saved `md.tsx` / `forms/*.tsx` on disk. | Save and reload inside the Configurator before running CLI saves, or reload the Configurator tab after direct disk edits. |

## Publish a model change

For changes already saved to disk, use the Node commands above. An edit confined to the SQL body after a trigger's `--MD>>` marker goes directly to `save-to-pg`. When deploying the result, publish the target schema's site bundles against the resulting PG revision through the environment's CLI publisher. [Run from Node](#run-from-node) · [Publication revisions](operations.md#git-revisions-for-a-site-publication)

For interactive edits made inside the configurator, follow its save and reload sequence.

1. Open the configuration's development configurator as its administrator and select **Metadata**. For a small model change, edit a field description and keep its code and type identity.
2. Choose **Save to TS** on the metadata tree toolbar. It writes the canonical sources. Complete the reload so the configurator works with the saved model. Review the source diff.
3. Choose **Save Sites** from the clean tree. It regenerates the site projections. Reload the configurator after generation.
4. Choose **Save to PG**. It publishes metadata, database types and configuration hooks. Look for **Configuration saved to PostgreSQL**. Refresh the application and inspect the field.
5. If the result says PostgreSQL was saved but source synchronization failed, the database was already updated. Reconcile the reported source change before publishing again.

If you use the configurator after a direct source edit, reload it to pick up the saved file. A layout-only caption edit needs site regeneration for the demo client. [Try the caption exercise](demo.md#edit-a-form-caption)

### Default forms by site

On a form, **Sites** controls where the form is available. **Default form for sites** (`main_form_sites$`) controls where its default roles apply. Leave this list empty to use the form as the default on every site in its `sites$` list.

For example, a shared order card can be available on two sites and serve as the default on the staff site. Assign these values in its `staticFieldValues$` block.

```ts
sites$: [app_site.staff$, app_site.portal$],
main_object_form$: true,
main_form_sites$: [app_site.staff$],
```

A second card for the same order type can declare `sites$: [app_site.portal$]` and `main_object_form$: true`. Opening an order on the portal uses the second card. Code on the portal can still open the shared card explicitly with its `open_$` method.

The scope applies to all active roles on the form, including Home, list, choice, object card, folder card and folder choice. Select at least one role before assigning a scope. Every site in the scope must also appear in **Sites**. Each site admits one default per object and role, and a single Home across all owners. Save Sites writes the effective flags into the site's form modules.

## Try a type change

In the demo configurator, find the string type **Short text (up to 12 characters)**. Change its length from 12 to 16 and update its description to **Short text (up to 16 characters)**. Use the publication sequence above. Open **Inputs, Markdown, masks & validation → Text** and enter 16 characters in **Short label**. The existing control uses the published scalar type. [String declaration](../solutions.demo/demo_typeser/md.tsx) · [Field definitions](../solutions.demo/demo_typeser/md.tsx)

## Form and list authoring

<a id="configuration-commands"></a>
<a id="live-command-permissions"></a>
<a id="system-menu"></a>
<a id="keyboard-shortcuts"></a>
<a id="standard-object-commands"></a>

- [Configuration commands and shortcuts](commands-and-shortcuts.md)

<a id="row-actions-selection-and-quick-filters"></a>
<a id="list-settings-at-runtime"></a>
<a id="format-list-rows-and-individual-fields"></a>
<a id="choose-which-fields-a-list-can-group-or-sort"></a>

- [Dynamic list settings](dynamic-list-settings.md)

<a id="edit-table-rows-and-show-totals"></a>
<a id="hierarchical-catalogs-and-characteristic-plans"></a>

- [Table and hierarchy forms](table-and-hierarchy-forms.md)
