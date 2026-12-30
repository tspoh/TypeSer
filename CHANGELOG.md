# Changelog

This changelog covers TypeSer v2 releases. The repository's first commit (`ebc0488`, November 24, 2026) already included the form runtime, dynamic lists and PostgreSQL register queries.

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [2.0.19] · 2026-12-29

### Core

- This release requires `@typeser/java-host` 2.0.6. Before starting the new host, [check and migrate every existing PostgreSQL configuration](docs/operations.md#add-accounting-register-support), including those without accounting registers. On older installations, apply the exchange migration first.
- Update [register handlers](docs/sql-triggers-and-rls.md#register-write-handlers) for in-memory rows and movement sets. In [object handlers](docs/sql-triggers-and-rls.md#lifetime-of-an-object-candidate), use the typed `object_row` and keep previous values needed later in `write_ctx.write_state`.
- Change deletion marks before the last `BeforeWrite` handler. Check `write_ctx.is_last` for final permission checks and locks. Changing the mark in the last handler rejects the write.
- Regenerate SQL headers and run Save to PG for each configuration before deploying clients. Older servers reject explicit document write commands.

#### Added

- Define [charts of accounts and accounting registers](docs/registers-and-queries.md#accounting-registers) with analytical dimensions. Post paired entries or separate debit and credit lines, then query balances and turnovers.
- [Exchange plans](docs/exchange-plans.md#model-and-units-of-change) transfer a document’s complete set of accounting entries, including an empty set after removal. Entries can arrive before the document.
- Save a posted document without reposting it, or explicitly repost or cancel posting. Configure the order of [register writes](docs/sql-triggers-and-rls.md#document-register-sets). Removing a register from the list leaves existing records in place.
- Configure [required register dimensions](docs/registers-and-queries.md#required-register-dimensions). The server checks them after `BeforeWrite`. Deletion and data loading skip this check.
- Design query-based reports with saved variants, hierarchical groups, register balances and spreadsheet templates. Export grouped rows and subtotals to Excel.
- [Drill into cells and charts](docs/spreadsheet-documents.md#read-data-and-preview) under the same site and user access rules as the original report. Saving variants requires write access.

#### Changed

- Save to PG reuses unchanged SQL and appends compatible columns without copying rows. Use explicit column names in custom SQL that depends on column order.
- Save to PG builds search and ordering indexes in batches after commit to reduce lock usage. [Resume interrupted builds](docs/operations.md#resume-search-and-ordering-indexes).
- New MCP projects use the updated SDK. Upgrades from 2.0.18 keep the installed SDK versions.

#### Fixed

- Register totals and slices accept composite dimensions with unused reference fields. Republish affected configurations to rebuild their auxiliary tables.
- Objects with more than 100 fields and wide lists open without exceeding PostgreSQL’s function argument limit.

### Demo solution

- After migration, the first Save to PG fills missing journal entries for posted Warehouse documents and adds a $5,000 owner deposit.

#### Added

- Ten interactive reports cover the Warehouse ledger and supporting registers. Follow a [balance sheet amount](docs/warehouse-commerce.md#double-entry-accounting) to journal entries and source documents.
- Select a bar in [Sales Margin](docs/demo-features.md#documents-registers--print) to see the invoices behind each warehouse’s sales and gross profit. Guests and read-only warehouse managers can open reports and documents within their access rights.

## [2.0.18] · 2026-12-21

### Core

#### Added

- [Exchange plans](docs/exchange-plans.md) in All functions and an [exchange protocol specification](docs/exchange-protocol.md).

#### Fixed

- Fixed permission cleanup, register transfers and cancellation of incomplete exchange setups.

## [2.0.17] · 2026-12-21

### Core

#### Added

- Edit an exchange plan's content in the configurator. Choose the registration mode for each type and change its order within a group.
- Exchange plans track changes for each recipient. Two configurations can exchange settings, catalogs, characteristic type plans, documents, independent and recorder-based information registers, and entries in balance and turnover registers. Table and field names can differ. The receiver recalculates totals.
- Applications choose recipients and select changes for each message. They can accept or skip each incoming item and independently request its return. Acknowledging a message and removing registrations are separate operations. Within a selection, documents and their deletions precede register sets. The plan controls the order of the registers.
- Independent registers can exchange a single period, a group of rows or the whole register. A partial selection matches pending groups for that recipient. Each selected group is sent in full. The sender orders rows by period and declared dimensions. The receiver can skip a set or correct its rows in `BeforeWrite` before the writer checks group membership and duplicate keys.
- Custom triggers can issue, read and retry `typeser-exchange/2` JSON files. Each side needs a compatible data contract and trusted delivery. Existing transport limits apply. The file format excludes configuration changes and binary fields.
- Trusted application code can look up an exchange node by code and request stricter message numbering for a single read. A lookup respects row access and returns the plan's empty reference for a missing or hidden node. Delivery still requires the exact agreed address.
- File numbers run from 1 to 9,999,999,999 within a channel cycle. An explicit local selection can assign 0 to a registration.
- Exchange node versions advance from 2,147,483,647 to 0. A stale copy can have the same version again after 2³¹ updates. File numbering is independent.

#### Changed

- Publishing a plan without a type clears that plan's pending and numbered registrations for the type. Other plans keep their registrations. Adding the type again does not register existing data.
- **Upgrade existing configuration schemas before publishing.** This release requires `@typeser/java-host` 2.0.5. Run the [PostgreSQL 18 upgrade](docs/operations.md#add-exchange-plan-support) for each earlier `a_type_typ` enum, including configurations without exchange plans. Save to PG still rejects the earlier enum.
- Trusted loading now accepts an empty owner for items and folders in subordinate catalogs. Ordinary writes still require an owner.
- When replacing a recorder's set, the writer applies the filter's recorder after `BeforeWrite`, even on ordinary writes. The handler sees each original reference and can refuse the write. An ordinary replacement with movements still requires the document in the filter to exist.
- Independent saves can run concurrently when exchange plans, code uniqueness checks or register write handlers are enabled.
- Ordinary JSON saves of simple catalogs can avoid creating a temporary table for each row. Partial selections can narrow a recipient's queue by a typed dimension before checking the full filter.
- The [README](README.md) now links directly to the generated forms and four live applications.
- The [README](README.md#replace-legacy-software-at-your-own-pace) and [FAQ](docs/faq.md#can-i-replace-a-legacy-system-in-stages) explain how to introduce TypeSer one process at a time and when you need an adapter.
- The [documentation](docs/README.md#install-the-typeser-skill-for-your-coding-agent) and home page now include an installation command for the optional `typeser-erp` skill.

#### Fixed

- Trusted loading preserves a child's reference to a missing parent and a register entry's reference to a missing document. Both can remain absent indefinitely, including in applications without exchange plans.
- Ordinary document deletion now writes an empty set for each recorder register, including those without rows. Register handlers and recipients see that replacement. Loading a deletion still leaves movements alone.
- In a distributed exchange, accepting and returning an independent register group starts a fresh registration for the sender. The old message number can no longer clear that return.
- The Markdown editor’s **Table**, **Link** and **All actions** menus now open next to their buttons in floating forms. The form no longer clips the menus.

### Demo solution

#### Changed

- New [Warehouse packs](docs/demo.md#warehouse-trading-inventory-and-finance) show sizes and variants near the start of each SKU name. The large pack uses 15 sizes per variant and keeps its 3,600 items. Previously loaded items keep their names and sizes.
- The [home page](https://typeser.com/#legacy-modernization) and [Under the hood](https://typeser.com/under-the-hood.html#exchange-plans) explain how exchange plans connect independent applications during and after a migration.
- Updated the [Philosophy guide](docs/philosophy.md).

## [2.0.16] · 2026-12-18

### Core

#### Added

- Choose a checkbox, drop-down list or switch for Boolean fields in generated forms. Existing fields keep their checkboxes. [Boolean controls](docs/reactive-forms.md#boolean-fields-in-generated-forms)
- Define an input mask on a string type and override it for individual fields.

#### Changed

- Markdown editors now use more of the available width by default.

#### Fixed

- Short drop-down lists no longer show a scrollbar when all options fit.

### Demo solution

#### Added

- Try the generated list and record forms in the Shipping boxes catalog with three sample boxes.

#### Changed

- Updated the home page.

## [2.0.15] · 2026-12-17

### Core

#### Added

- Run `typeser check-model dev <schema> --json` to check metadata identities and managed imports locally before starting Java or PostgreSQL. [Source checks](docs/source-authoring.md#run-from-node)

#### Changed

- Automated `--setup` now exits with code 1 when local setup needs input or inspection. A completed plan still returns `skipped`. [Set up a cloned application](packages/create-typeser/README.md#set-up-a-cloned-application)
- New projects use TypeScript 7.1.2. The platform continues to use `@typeser/java-host@2.0.4`. [Release checks](docs/release-acceptance.md)

#### Fixed

- Metadata completion counts forms such as `invoice.pdf.tsx` when assigning `code$` values and preserves valid imports through re-exports. When an import omits the extension, both the checker and completion tool prefer `.ts` over `.tsx`. [Module lookup and ambiguous imports](docs/source-authoring.md#run-from-node)
- After `--sources-only`, you can build before interactive `--setup` when the only local state is a recognized build manifest, including one created by TypeSer 2.0.14.
- The [Restaurant 0.0.3 examples](packages/create-typeser/README.md#choose-a-starting-point) use `--platform-version=2.0.14` with the new wizard to match the template’s required platform.

### Demo solution

#### Added

- Follow a receipt correction through stock, cost and supplier balances, then reproduce the result with the [Warehouse PostgreSQL suite](docs/warehouse-commerce.md#fresh-disposable-test-database).

#### Fixed

- The [first form edit](docs/demo.md#edit-a-form-caption) now points to the visible Home caption in your npm project or a Warehouse checkout.
- The site build gives the shared stylesheet a new URL when its contents change. Returning visitors can load updated page layouts without clearing their browser cache.

## [2.0.14] · 2026-12-17

### Core

#### Added

- Preview a project with `--dry-run`, prepare editable sources with `--sources-only` or automate local setup with `--non-interactive --db-mode=new`. Use `--json` for machine-readable results.
- `create-typeser` supports `--template=<package>[@<version>]` and `--template-archive <config.tgz>` to copy a configuration into `solutions/<schema>/` with its class names, `code$` identities and license notices. Add `--clean` for templates that provide a clean initializer. `npm run pack:configuration` validates optional `typeserTemplate` metadata. [Start from a configuration template](packages/create-typeser/README.md#start-from-a-configuration-template)
- The [application examples](docs/application-examples.md) and optional [coding agent skill](skills/typeser-erp/SKILL.md) show how to build internal tools and business applications, from request tracking to Warehouse and Restaurant ERP workflows. New npm projects link to the examples from `AGENTS.md` when the installed platform includes them.

#### Changed

- `npm run pack:configuration` includes the configuration's optional `description`, `keywords` and `homepage` in its npm package. [Package metadata](docs/source-authoring.md#pack-from-a-typeser-checkout)

#### Fixed

- The initializer checks package schemas and application keys before installation. Use `--schema` to choose your own name. Repeating a command reports conflicting options before resuming setup.
- The initializer now rejects incompatible TypeSer prereleases during preview and creation when npm simplifies a configuration's peer range to `*`, as in `* || >=2.1.0-rc.1`.
- Source import normalization treats equivalent public exports (`typeser/ui-items`, `typeser/ui-enums`, `typeser/app-manager`) and their internal platform modules as the same source, preventing import conflicts when saving or checking forms and managed blocks.

### Demo solution

#### Added

- [How to Build Your Own ERP with AI Coding Agents](solutions.demo/demo_typeser/app/public/build-your-own-erp.html) helps business owners prototype a workflow before hiring a developer. The guide traces both sides of a Warehouse transfer and compares recorded Restaurant profit with a hypothetical change in coffee prices.

#### Changed

- The homepage lists Warehouse and Restaurant together under **Live demos**, with direct links to the applications and their source. [Under the hood](solutions.demo/demo_typeser/app/public/under-the-hood.html) brings together the Warehouse walkthroughs and twelve interactive platform examples.

## [2.0.13] · 2026-12-16

### Core

#### Changed

- TypeSer sets `max_locks_per_transaction = 128` when it creates a PostgreSQL cluster. Existing clusters keep their settings. [PostgreSQL troubleshooting](docs/operations.md#troubleshooting)

#### Fixed

- Publishing large configurations and deleting many objects in one transaction now use fewer PostgreSQL locks, reducing the risk of running out of shared lock memory.

### Demo solution

#### Added

- The TypeSer homepage and Warehouse Home now link to the [Restaurant demo](https://restaurant.typeser.com/).

## [2.0.12] · 2026-12-15

### Core

#### Added

- Choose an icon for each navigation subsystem in the configurator or set `picture$` in metadata. The icons work offline in the application menu and the site preview. [Configure subsystems](docs/metadata-first-guide.md#declare-the-metadata-model)
- Run `npm run pack:configuration -- <schema>` in the TypeSer checkout to build an npm archive for one registered configuration. TypeSer generates a portable registry inside the archive so you can keep local settings outside the configuration repository. [Pack a configuration](docs/source-authoring.md#pack-from-a-typeser-checkout)
- Site publication and source comparisons now support a separate Git repository for each configuration. Each site records its own configuration commit alongside the platform commit. [Repository layouts](docs/operations.md#git-revisions-for-a-site-publication)

#### Changed

- Standard accumulation register lists show a green plus for increases and a red minus for decreases. Hover over the blank heading to see the column name.

#### Fixed

- Table rows stay aligned with their headers when the selection checkbox column appears or disappears.

## [2.0.11] · 2026-12-15

### Core

**Upgrading existing installations** — Update the Java host to `2.0.4` and run **Save to PG** for each schema to apply the runtime changes. For a dedicated preview site, [install configuration-level write guards before reopening access](docs/sql-triggers-and-rls.md#updating-a-dedicated-preview-host). Before using [configuration numbers](docs/operations.md#add-a-configuration) above 9, check `app.entity_schema.local_number`. If its constraint still caps numbers at 9, migrate it separately.

#### Added

- Repeat `--with=` to install [configuration packages](packages/create-typeser/README.md#configuration-packages) in a new project. In [Docker Compose](docs/docker-dev.md#choose-a-configuration), set `TYPESER_DEMO_PACKAGE` on a fresh volume to run one package on the Warehouse ports.
- Applications can [show disabled standard commands](docs/commands-and-shortcuts.md#unavailable-commands) on readable forms and lists. Both demo clients enable this option. Edit, View, Copy, Delete and Post require a row with a reference. Record and draft restrictions apply independently.
- Set [required fields](docs/reactive-forms.md#required-fields-and-code-editing) on a type in the configurator. Required collections need at least one row. Postable documents can still be saved as incomplete drafts. Save to TS preserves explicit overrides of standard requirements. After enabling automatic numbering, you can reset a conflicting code requirement to Auto.

#### Changed

- Public (`www`) sites treat an invalid session cookie as a visitor session and clear the cookie on `init`. Protected modes, login links, bearer tokens and user substitution keep their existing checks. Public uploads still require a session.
- [Boolean settings on fields and form items](docs/architecture.md#boolean-properties-on-fields-and-form-items) now distinguish Auto from an explicit No. Handle `null` in custom TypeScript by applying the property's default.
- Application registries now accept configuration numbers from 1 through 99 per environment.
- Auto-numbered catalogs and characteristic type plans ask before a user edits a code. Set `warning_on_edit_representation$` to `dont_show$` on an input to skip the prompt.
- Catalogs numbered within each owner can enable `clear_code_on_owner_change$` to clear the code when the owner is selected, changed or removed, including for owners of multiple types. The default is off.
- [Forms, usual groups and tab pages](docs/reactive-forms.md#spacing-between-form-items) now use 5 CSS pixels of spacing at 100% scale for Auto or omitted spacing. Use `ui_enum_form_item_spacing.none$` to keep items flush.
- [Docker Compose](docs/docker-dev.md#start) uses a prebuilt AMD64 or ARM64 image. Existing volumes keep their installed version.

#### Fixed

- Required fields in table rows report one error per field path, even when several columns display the same value. In dependent tables, messages identify each parent row and take you to the affected cell.
- Object forms can edit `items$` and its nested fields without overwriting a matching control or its properties. A nested field named `current_data$` no longer prevents the form from opening.
- Resizing a window no longer blanks a form when table pagination appears or disappears.
- Root links with only `ref`, `utm_*`, `gclid`, `fbclid` or `msclkid` open the landing page. Application parameters still open the app.

### Demo solution

#### Added

- Start Warehouse directly from Docker Hub without cloning the repository. The landing page now includes a customer balance workflow you can rebuild in the demo.

#### Changed

- Warehouse shows posted costs and margins alongside document lines, with totals in the table footer. Empty valuation columns stay hidden. Editing the document hides the previous valuation. The warehouse tree opens fully expanded.

## [2.0.10] · 2026-12-13

### Core

Run **Save to PG** before using word search in a new client. This updates the search routines and publishes the configuration.

#### Added

- Accumulation registers can maintain [monthly balances](docs/registers-and-queries.md#monthly-balances) for historical queries and opening balances under row-level security. Backdated postings, corrections and cancellations update balances in the same transaction.
- Administrators can [recalculate totals](docs/registers-and-queries.md#recalculate-totals) for selected registers from **Service** or **All functions → Standard**.
- `create-typeser --setup` configures the JDK, PostgreSQL and dev secrets for a [cloned workspace](docs/getting-started.md#set-up-a-cloned-workspace). It publishes registered dev schemas on new databases and checks existing ones without publishing.
- Run `docker compose up -d` in a [TypeSer checkout](docs/docker-dev.md#start) to start the Configurator and a writable Warehouse demo.
- The [release workflow](CONTRIBUTING.md#docker-hub-release) can publish Linux AMD64 and ARM64 images to Docker Hub after a stable GitHub and npm release. The published Compose configuration pins the tested image by digest.

#### Changed

- Dynamic View reads rows and totals from one PostgreSQL snapshot per page, even during concurrent postings. Totals, print and XLSX respect filters, search, report parameters and row-level security.
- New and copied documents default to midnight on the current local date.
- [Closing a form with an unfinished selection](docs/commands-and-shortcuts.md) offers **Keep editing** or **Discard changes**, including in table cells and when switching sections. **Undo input** restores just the field.
- A blocking dialog disables the underlying list's close icon on its tab and in **All tabs**.
- Open tabs receive [updated URL parameters](docs/reactive-forms.md#route-parameters-and-form-instances) through `RuntimeForm.on_route_parameters_$`.
- Search shows a flat list of matches in `source_tree` views. Clearing the search restores the tree.
- Generated forms and collection editors use checkboxes for Booleans, with a third state for nullable fields.
- Java host 2.0.3 uses Spring Boot 4.2.0, Tomcat 11.0.30 and PostgreSQL JDBC 42.7.15. Application templates use Vite 8.4.2.

#### Fixed

- The Configurator disables Save to TS, Save Sites and Save to PG for configurations loaded from `node_modules`. You can still explore the model and try edits.
- Navigation updates when permissions change. If the menu fails to rebuild, the last working menu stays visible until the next successful refresh.
- Production builds preserve ordinary property names when shortening TypeSer fields across JavaScript chunks, including fields used by installed applications.
- Dynamic View excludes navigation-only folders from filtered totals. Report captions and empty lists ignore inaccessible filters and groups without active, visible conditions.
- List searches and reference choices match word prefixes even when a Unicode word exceeds the PostgreSQL full-text lexeme limit.
- Confirming an automatic number change preserves the first edit or pasted text.
- Mobile dialogs no longer open off-screen.
- The launcher, Spring MCP resolver and `create-typeser --setup` find `@typeser/java-host` in a parent workspace.

### Demo solution

**Upgrading Warehouse from 2.0.9 requires a [fresh demo schema](docs/warehouse-commerce.md#recreating-the-local-development-schema).** Keep the original database if you need its demo data. Your application schema upgrades separately.

Upgrades from 2.0.7 or 2.0.8 remove obsolete assets only when the full set matches the original paths and hashes. [Check for leftover assets](docs/operations.md#check-obsolete-warehouse-assets) in 2.0.9 builds.

#### Added

- Warehouse tracks moving-average inventory costs and customer and supplier balances. Seven document types cover receipts, sales, transfers, write-offs, inventory counts, minimum stock and payments.
- Seven reports cover inventory, sales, customer and supplier balances, expenses and profit. The [Warehouse walkthrough](docs/warehouse-commerce.md) traces $300 in sales to $90 in net profit using the January 2025 documents.

#### Changed

- Operators with limited catalog access can edit only private counterparties in their assigned warehouses. Moving a counterparty requires access to both warehouses.
- Inventory counts use the audit date and recorder to determine stock.
- **Profit and loss** reads the summary, expense categories and source documents from one snapshot and prints only completed calculations for the selected period and warehouse.
- Report links retain periods and filters across tabs. Exports include all matching pages.
- [Item search](docs/warehouse-commerce.md#find-an-item) matches word prefixes and SKU codes.

#### Fixed

- Guests see file names and dates without author columns in document attachments. Editors can see authors in attachment cards even when the posting period is closed.
- Saving the configuration preserves the administrator's finance permissions.
- Posting an inventory count protects earlier documents with the same timestamp.
- **Sales and gross profit** uses the same margin for sorting, filtering, printing and XLSX. The total uses overall gross profit and revenue.
- Reports handle end-of-day boundaries and zero-value inventory consistently. Totals keep different units separate.

## [2.0.9] · 2026-12-11

### Core

For a binary upgrade from 2.0.8, install the matching packages with `npm install --save-exact typeser@2.0.9 @typeser/java-host@2.0.2`. Run **Save to PG** for each affected configuration to apply the runtime SQL changes. New projects can use `create-typeser@2.0.9`.

#### Added

- Deletion cascades to descendants, subordinate catalogs and independent register rows linked by `master$` dimensions. A handler veto rolls back the cascade. Load mode deletes only the selected object.
- Catalogs, documents and characteristic type plans can share a value register through a reference union. Numeric characteristics can enforce narrower limits before rounding.
- Forms can validate offscreen rows and use `report_table_error_$` to focus the offending cell.
- In-memory rows support separate draft editors. Tables support column reordering, and editable trees can sort siblings or entire branches.
- The Configurator previews site navigation and flags missing permissive read policies without changing access.
- The `a_site_http_route_refusal()` hook can return HTTP 503 before application handlers run.
- In `typeser dev`, use `r` or `r <site>` to restart all Vite sites or one site while Java keeps running.

#### Changed

- Edit locks check type and object permissions on acquisition and renewal. Independent registers also check the row's PostgreSQL update policy.
- Subordinate catalog records require an owner even during load. Existing items and folders retain their kind.
- Site publication preserves third-party files and registered JARs. Failed updates restore the previous bundle or retain a recovery backup.
- The MCP SDK is optional and disabled by default. Use `create-typeser --with-mcp` with or without Warehouse.
- Java host 2.0.2 supports whole-file form projection. **Save Sites** checks dependencies before writing, and both **Save Sites** and **Save to TS** preserve import aliases and side-effect order.
- To calculate opening balances, the planner can scan forward or subtract later movements from totals.
- Batch deletes avoid repeated scans of deep hierarchies.

#### Fixed

- Concurrent child creation, reassignment and register writes now respect cascading deletions and rollback.
- `BalanceAndTurnovers` returns no rows when the end precedes the start.
- Cell edits clear linked choices only in the current row and respect `DontChange`.
- Resetting table settings preserves columns hidden by application code. Failed tree sorts preserve row order.
- The MCP resolver uses the registered environment's Java modules and matching host.

### Demo solution

#### Added

- The Warehouse guide follows a receipt through stock balances, the portal and printing.

#### Changed

- Upgrades from 2.0.7 and 2.0.8 recognize original Warehouse assets even after filename changes and preserve modified files.

#### Fixed

- Stock document previews and XLSX exports preserve each line's unit, even when different units share a name.

## [2.0.8] · 2026-12-06

### Core

Binary installations reuse `@typeser/java-host@2.0.1`. The snapshot generator changes require a host built from the 2.0.8 Java sources.

#### Added

- Information, accumulation and turnover registers can accept multiple document types as recorders through `md_ref_union`. UUID order breaks ties at equal timestamps.
- Shared `BeforeWrite` and `OnWrite` subscriptions can adjust movements or reject a posting after checking balances or slices.
- Transactional locks cover objects, register dimensions and monthly scopes. Forms can acquire session edit locks, renew them automatically and release them on disposal.
- Documents can share a numbering sequence by prefix and reset it by year, quarter, month or day. Transactional checks enforce uniqueness.
- Register queries and Dynamic Views support `Turnovers` and `BalanceAndTurnovers` by recorder or calendar period, with optional period boundaries.
- Object and register writes pass `params` and `load_mode` through to trigger handlers.
- Choice editors support reference unions. Quick choice matches up to 20 word prefixes in any order.
- The reporting period picker supports 30 UTC presets, open bounds and navigation between adjacent periods.
- Forms support radio buttons, segmented controls, formatted labels, masked inputs and columns pinned on either side.
- The [metadata-first guide](docs/metadata-first-guide.md) shows how to build an application from TypeScript metadata.

#### Changed

- `md_number` limits digit count and precision to 15 across metadata, PostgreSQL and runtime values. Spreadsheet formats now allow up to 15 decimal places, down from 28.
- Metadata validation rejects `sys_uuid` for standard `code$` and `description$` fields.
- `save-sites` checks dependencies before clearing or writing a site's files and reports missing value imports.
- For balances on a given date, the planner chooses between scanning forward and subtracting later movements from totals. Register joins apply selective filters earlier.
- The snapshot generator now tracks changes to document numbering and reference families.
- Dynamic Views defer loading data and characteristics until a tab or pop-up becomes visible.

#### Fixed

- Deleting a document concurrently with its first posting no longer leaves orphaned movements.
- Numbering remains serialized when a `BeforeWrite` handler changes the numbering scope.
- Accumulation register totals avoid overflow during aggregation.
- Independent register editors preserve keys when deleting rows.
- Automatic turnover periods account for hidden period columns used in filters, search, ordering and grouping.
- Reference pickers resolve negative type codes in the active configuration and convert initial filter values to the declared types.
- npm-managed dev sessions keep running when standard input closes while the parent npm process is alive.

### Demo solution

#### Added

- Warehouse includes interactive examples for **Balance, turnovers & periods** and **ERP controls, periods & pinned columns**.

#### Changed

- Warehouse checks for negative capacity balances in the register's `OnWrite` trigger.

## [2.0.7] · 2026-12-03

Reuses `@typeser/java-host@2.0.1`.

- The CLI connects directly to `127.0.0.1` for local requests, avoiding IPv6 timeouts on Windows and keeping deployment tokens and cookies out of HTTP proxies.
- On Windows, managed PostgreSQL starts and reconnects in directories with non-ASCII names.
- Stopping an npm-managed dev session shuts down Vite, Java and managed PostgreSQL, freeing their ports for the next run.
- Release archives preserve file contents byte for byte. GitHub release drafts stay pinned to the verified commit even when `main` advances.

## [2.0.6] · 2026-12-03

- Keep the development Java host attached to the dev session console (`detached: false`) and stop it automatically when the parent `typeser dev` stdin pipe closes, preventing orphaned `java` processes (`TypeSer port ... is already in use`) after closing the terminal or terminating `npm run dev` abruptly.
- Add `.github/workflows/release-draft.yml` (`scripts/prepare-github-release.mjs`) to automatically create or update a Draft GitHub Release from `package.json` and `CHANGELOG.md` after a release PR is merged into `main`. Reuses `@typeser/java-host@2.0.1`.

## [2.0.5] · 2026-12-03

- Start the project-managed PostgreSQL server directly under the Windows desktop account during setup and `npm run dev`, inheriting the parent console so worker processes do not open extra terminal windows and avoiding the `pg_ctl start` process-token error on affected machines.
- Fix narrow-viewport choice-field button sizing and `Search commands` layout on the mobile Warehouse stock page (`/sku-stock`).
- Add `WebSite` JSON-LD metadata and include the `TypeSer` brand in the landing page `<h1>`. Reuses `@typeser/java-host@2.0.1`.

## [2.0.4] · 2026-12-02

Reuses `@typeser/java-host@2.0.1`.

- PostgreSQL can inline `slice_last` and `slice_first` register queries now that they read columns directly without a JSON round trip.
- Dynamic View defers row serialization and child checks until it selects the requested page of a custom query. Wide, flat queries can avoid spilling to disk.
- Views skip serialization of empty fixed settings.

## [2.0.3] · 2026-12-01

- Pre-bundle CommonJS `react` and `react-dom` entries in Vite dev mode (`optimizeDeps.include`) so blank consumer applications, their configurator (`dba`) and auth sites load cleanly without `react/index.js` export errors.
- Expand Windows 8.3 short paths with `realpathSync.native` in `typeser dev` and `typeser build` so Vite 8 `server.fs.allow` does not reject projects opened through short-name directories.
- Pass `import.meta.env.TYPESER_ENVIRONMENT` (`"dev"`) in `typeser dev` so browser tab titles show `dev:` instead of `undefined:`.
- Update `terser` to `5.51.4` (`GHSA-6jpm-p5cq-9q44`) and fix four-segment JDK version comparisons in `create-typeser`. Reuses `@typeser/java-host@2.0.1`. (Supersedes `v2.0.2`, which was not published to npm.)

## [2.0.1] · 2026-12-01

- Java 21 is the minimum host runtime. The initializer accepts JDK 21–26 and offers separate verified or latest stable downloads for JDK 26 and PostgreSQL 18.
- The platform ships Java sources and SQL. For a binary upgrade from 2.0.0, install `typeser@2.0.1` and `@typeser/java-host@2.0.1` together.
- `create-typeser --java-host source` compiles platform and application sources with Maven Wrapper.
- Database setup offers a `server` mode that provisions an application database and login on a running local PostgreSQL server and performs the first Save to PG.

## [2.0.0] · 2026-11-30

The Warehouse reference configuration is distributed as `demo_typeser`. Its workspace, portal and integration site share one PostgreSQL ledger and access policies. The initializer can install the matching registry version or a local platform archive, create an application-owned configuration and connect the bundled demo.

### Added

- A Warehouse Portal and standard workspace share stock totals, minimums and warehouse permissions. Public visitors and the two manager accounts see different records.

### Changed

- Consumer builds apply the runtime SQL boundary and share production minification with the checkout. The browser loads list settings, reference tools, Markdown editing and spreadsheet export on demand.
- The application initializer offers QR graphics and MCP integration as optional packages.

## [0.1.4] · Local release candidate

### Added

- TypeScript metadata generates PostgreSQL types, tables and routines. Reactive forms, configurable dynamic lists and conditional formatting use the same model.
- Accumulation and information registers support accounting totals, periodic records and date slices. PostgreSQL row policies and live capabilities drive access in the UI.
- Spreadsheet templates support print preview, browser printing and Excel workbooks.
- Save Sites generates a separate model and forms for each site. The `create-typeser` initializer installs a platform archive and prepares Java, PostgreSQL and a blank application.
