# Changelog

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [2.0.9] · 2026-12-11

For a binary upgrade from 2.0.8, install the matching packages with `npm install --save-exact typeser@2.0.9 @typeser/java-host@2.0.2`. Run **Save to PG** for each affected configuration to apply the runtime SQL changes. New projects can use `create-typeser@2.0.9`.

### Forms, tables and navigation

- Editing a table cell clears its linked choices in the current row and respects `DontChange`. Dynamic View list parameters decode serialized references in the configuration that owns the parameter.
- Acquiring and renewing an edit lock checks the user's edit capability for the type and object. Independent registers also check the row's PostgreSQL update policy. A refused renewal stops the form's heartbeat and leaves the form available for reacquiring the lock.

- In-memory row types can declare a default editor with `main_object_form$` and scope it with `main_form_sites$`. Add, Edit and Copy open that form on a detached draft. Accept applies the edits and Cancel discards them.
- Parent forms can validate required cells across an entire editable table, including offscreen rows. Application code can report a cell or cross-row error with `report_table_error_$`. Selecting a message opens the enclosing tab, scrolls to the row and focuses the visible field.
- Static tables expose **Columns** and **Column order** even when their command bar appears first. Resetting personal settings preserves columns hidden by application code. Editable in-memory trees support ascending and descending sorts on the current column, either among siblings or recursively within branches. Failed sorts preserve the previous order. Tables support column reordering and drag-and-drop. The nullable `change_row_order$` setting lets a form explicitly disable row reordering.
- Text inputs, textareas and editable content retain their native Enter and Space handling. Object-form routes use the owner type only for persistent objects, so in-memory row editors do not acquire an object URL.
- Form themes now reach floating windows, dropdown lists, reference pickers, menus and validation balloons through `theme_class_name$` and `OverlayThemeScope$`. The forms guide also documents route parameters, keyed form instances and which styling options retain automatic layout.
- The Configurator previews a site's Home, subsystems, forms, lists and commands and flags missing permissive read policies. The preview is read-only and runtime access still follows the user's permissions.

### Metadata, PostgreSQL and deletion

- `BalanceAndTurnovers` returns no rows for reversed boundaries. Opening balances can use a forward scan or subtract later movements from totals, and the planner distinguishes non-ASCII text prefixes when estimating scan costs.

- Catalogs, documents and characteristic type plans can share a characteristic value register through a reference union, or use dedicated registers. Numeric characteristic types can narrow precision, scale and bounds within their base type through `characteristic_number_types$`. Entry and persistence validate the original value before rounding.
- Reference dimensions of independent information registers can be declared `master$`. Ordinary direct deletion runs the object's deletion checks, cascades through descendants and subordinate catalogs, and removes matching master-register rows through register write handlers. A refusal rolls back the cascade. Load-mode deletion affects only the selected object.
- Subordinate catalog records require an owner, including during load. An existing hierarchy record keeps its item or folder kind (`is_group$`) even in load mode. Concurrent creation or reassignment of children, master-register writes and recorder movements are coordinated with deletion. Marked-object batches and nested deletion handlers recheck changed records, preserve rollback and avoid repeatedly scanning deep descendant chains.
- The guides document how to check existing data before narrowing a 15-digit numeric field and how inactive records and missing rows affect `SliceFirst` and `SliceLast` queries.

### Authoring, installation and publication

- The MCP resolver uses the registered environment's Java modules and the matching binary host. The explicit environment flag accepts Windows environment-variable casing. Restarting a renamed Vite site updates its displayed name and restart selector.

- **Save to TS** and **Save Sites** reconcile form imports by module, exported name, local alias and type or value use, preserving the order of side-effect imports such as stylesheets. **Save Sites** resolves imports between forms in their site-specific output and reports missing dependencies before writing. The Java 2.0.2 host supports whole-file form projection, including templates containing marker text in a string literal.
- In `typeser dev`, enter `r` to restart all Vite sites or `r <site>` to restart one while retaining the Java process.
- `create-typeser` offers the MCP SDK independently of the Warehouse demo. Pass `--with-mcp` to enable it in a noninteractive installation. The default is off. `typeser host dev --dry-run` reports the resolved `mcpEnabled` value. The Java host passes it to PostgreSQL as `typeser.mcp_enabled`. The MCP SQL integration reads it with `a_mcp_enabled()`, and `a_site_http_route_refusal()` can return HTTP 503 before application handlers run. Ordinary sites work without the SDK. Enabled projects can open the request widget.
- Site publication tracks ownership of files and directories and preserves third-party assets and registered JARs. Sites built by 2.0.7 or 2.0.8 can upgrade their original Warehouse assets even when the new bundle uses different filenames. Modified files remain protected. Failed publication restores the previous bundle or retains the backup with recovery diagnostics.

### Warehouse demo

- The ERP workspace, portal and integration site now use shared UI modules. The package retains the old integration entry points and assets for projects with a saved site registry.
- Stock document previews and XLSX output retain each line's unit and distinguish different catalog units with the same printed name. The demo landing page and guide now trace a receipt through stock balances, the warehouse portal and printing with links to the live examples.

## [2.0.8] · 2026-12-06

Major ERP platform update expanding metadata modeling, PostgreSQL ledger and virtual register queries, reactive ERP form controls, site-projection validation, and documentation.

The binary installation reuses `@typeser/java-host@2.0.1`. The snapshot generator change below applies to hosts built from the 2.0.8 Java sources.

### Added

- **Polymorphic register recorders & register write triggers:** Recorder-owned information, accumulation, and turnover registers now accept a named `md_ref_union` of concrete document types on `recorder$` (validated by `a_register_recorder_value` with full UUID B-tree tie-breaking at equal timestamps) and support `BeforeWrite` / `OnWrite` write triggers (including shared subscriptions across multiple registers) that can adjust candidate movements or reject a posting after inspecting updated balances or slices.
- **UUID scalar & built-in family reference unions:** Add `sys_uuid` (with empty-UUID checks via `isEmptyUuidValue$`) and configuration-scoped family reference unions `sys_any_document_ref`, `sys_any_catalog_ref`, `sys_any_enum_ref`, and `sys_any_ref`.
- **Shared document numerators & prefix numbering:** Add `md_document_numerator` and `sys_document_codes_periodicity` (`non_periodical`, `year`, `quarter`, `month`, `day`) backed by transactional numbering tables (`a_object_number`, `a_numerator_map`, `a_number_scope_lock`) and SQL routines (`a_next_object_code`, `a_next_document_number`, `a_prefix_upper_bound`, `a_sync_stored_object_number`, `a_rebuild_object_numbers`) for prefix-scoped auto-numbering and concurrent uniqueness checks.
- **Write parameters (`params`) & `load_mode`:** Pass optional JSONB `params` and Boolean `load_mode` through `a_call_json_save_obj`, `a_call_save_obj`, `a_call_delete_obj`, `a_call_save_register_set`, `PersistentWriteOptions$` (`RuntimeForm.save_$` / `accept_$`), and all object/register trigger contexts (`a_before_write_ctx`, `a_on_write_ctx`, `a_delete_ctx`, `a_register_before_write_ctx`, `a_register_on_write_ctx`).
- **Transactional data locks & form edit locks:** Add explicit transactional data locks (`a_call_data_lock`, `a_call_lock_register_dimensions`, `a_lock_written_dimensions`, `a_lock_written_object`) using ordered advisory lock pairs across objects, dimensions, and monthly scopes, plus session-scoped form edit locks (`a_edit_lock`, `a_call_lock_data_for_edit`, `a_call_unlock_data_for_edit`, `a_call_renew_edit_locks`) wired into `RuntimeForm` (`lock_data_for_edit_$`, `unlock_data_for_edit_$`) and `lockDataForEdit_$` / `unlockDataForEdit_$` / `renewEditLocks_$` with periodic renewal and release on dispose.
- **Interval turnovers & BalanceAndTurnovers virtual tables:** Support `Turnovers(begin, end, periodicity, condition)` and `BalanceAndTurnovers(begin, end, periodicity, method, condition)` in the register query compiler and Dynamic Views with `None`, calendar (`Second` through `Year`, ISO Monday weeks, ten-day and half-year grains), `Recorder`, and `Auto` periodicity, `Records` / `RecordsAndPeriodBoundaries` methods, and `IN` / `NOT IN` list filters.
- **ERP form controls & rich field presentation:**
  - Radio and segmented tumbler fields (`sys_ui_f_field_radio`) with explicit `choice_list$`, automatic enum/Boolean options, multi-column layouts, and arrow-key navigation.
  - Standard reporting period picker (`sys_ui_f_field_period`, `sys_standard_period`, `sys_standard_period_variant`, `resolveStandardPeriod$`, `shiftStandardPeriod$`, `formatStandardPeriod$`) with 30 UTC presets, previous/next stepping, dialog chooser, and open bounds.
  - Safe `FormattedString$` (`formattedString$`) on `Decoration.formatted_title$` and `FormLabel.formatted_value$` with per-segment font, colors, tooltips, links, click handlers, and `on_url_processing$` interception.
  - `extended_tooltip$` (inline or `?` popover button), `input_hint$` placeholder, `password_mode$` masking (inputs, labels, and table columns), `mark_negatives$` highlighting (`--ts-negative-color` in inputs, labels, table cells, and footers), `sys_ui_font` styling, and sticky pinned table columns (`fixing_in_table$` `left$` / `right$`) synced across headers, body rows, footers, and column resizes.
- **Union choice policies & multi-word quick choice:** Support `md_ref_union` and `md_scalar_ref_union` fields in choice parameter editors, runtime resolution, and PostgreSQL choice queries (`a_call_www_choice`) with branch isolation, transitive cascading `Clear` across local rows, root/form fields, owned tables, tree levels, and embedded objects, and multi-word prefix conjunction (up to 20 space-separated words in any order) across `included_in_search_representation$` and representation fields.
- **Public package export:** Expose `typeser/tree-wrappers` in `package.json` and re-export list/table/tree wrapper types from `typeser/types`.
- **Warehouse demo & public guides:** Add two new interactive feature pages in `demo_typeser` (**Balance, turnovers & periods** at `/feature-turnovers` and **ERP controls, periods & pinned columns** at `/feature-erp-controls`), move the capacity non-negative balance check into a register `OnWrite` trigger (`demo_feat_capacity$check_balance`), add `docs/metadata-first-guide.md`, and expand the public documentation for virtual register queries, ERP controls, union choices, site projection dependencies, save diagnostics, package entry points, RLS navigation visibility, and `a_auth_user.debug`.

### Changed

- Spreadsheet templates accept 0–15 decimal places in a number format (previously 0–28). Metadata validation rejects `sys_uuid` for the standard `code$` and `description$` fields.
- Tab groups honor `current_pages_state$` and update the visible pages and their titles as a page's visibility changes.
- **JS-safe number qualifiers:** Enforce the 15-digit JavaScript safe-integer bound (`MAX_SAFE_NUMBER_DIGITS$`) on `md_number` `digit_count$` and `precision$` across metadata, PostgreSQL domains, and runtime materialization, and widen accumulation register total aggregation casts (`::numeric`) to avoid intermediate domain overflow.
- **Register query planner & virtual join optimization:** Inline physical-column projections aligned to `pg_attribute.attnum` for compiled `balance` and `turnovers` functions (`a_conf_rewrite_register_function_sql`), choose dated balance execution (`$balance - active tail` vs forward scan) using bounded `SECURITY INVOKER` index-only probes (`a_register_balance_prefer_tail`), leakproof CTE join predicates, InitPlan-lifted `= ANY(...)` list filters, empty positive `IN` short-circuiting, and verified balance-policy projections refreshed on restore (`a_refresh_balance_policy_projection`). Optimize `a_register_virtual_join_plan` to emit plain `=` for proven `NOT NULL` dimensions (or `ARRAY[l] = ARRAY[r]` for nullable dimensions), preserve leading right-key order, and propagate selective join-key filters across `INNER` and `LEFT` joins. Mark `a_current_user_ref()` and `a_real_user_ref()` `PARALLEL SAFE` and `a_register_recorder_value()` `PARALLEL RESTRICTED`.
- **Lazy Dynamic View loading:** Defer Dynamic View data and characteristic-capability loading while hidden inside an inactive tab page or closed pop-up group, resume automatically when revealed, propagate `AbortSignal` through `fetchPost`, and suppress console noise for aborted requests.
- **Site projection preflight & save diagnostics:** Validate each site's full dependency graph before clearing or writing `sites/<site>/` files during `save-sites` (emitting `import type` / merged type aliases for type-only references to excluded classes and rejecting missing value dependencies), accept compatible `typeser/tree-wrappers` and `typeser/types` managed imports, and list missing mandatory standard fields or dirty metadata rows when CLI save commands require a clean tree.
- **Initializer packaging & snapshot tracking:** Copy initializer sources (`bin/*.mjs`, `lib/*.mjs`, `lib/provision-server.sql`) byte-for-byte (`copyFile`) in `scripts/pack-create.mjs` without manual LF/CRLF conversion while keeping the executable LF guard on `bin/create-typeser.mjs`, and include `document-numbering.ts` and `reference-family.ts` in `PgSnapshotText.generatorSources()`.

### Fixed

- An npm-managed dev session waits for parent-process detection before starting services. It stays running when standard input closes while the npm parent is alive, and detects parent exit on a 250 ms timer, including zombie processes on Linux.
- Reference pickers resolve negative metadata type codes in the active configuration. Creating a reference from a choice filter converts each initial field value through its declared type.
- **Concurrent recorder, numbering & register writes:** Prevent races between concurrent document deletion and first register movement insertion via `a_register_recorder_guard`, `a_lock_register_recorder`, and `FOR KEY SHARE` recorder checks (and refuse `BeforeWrite` handlers that leave movements for a deleted recorder), serialize numbering series via `a_lock_number_series_for_handlers` when `BeforeWrite` handlers can mutate numbering scopes, and derive independent info register editor keys through storage codecs so deleted rows keep valid keys.
- **Auto turnover periodicity with hidden paths:** Resolve `Auto` turnover periodicity in `a_call_www_view_query` after compiling filters, search, ordering, and ordinary grouping paths so hidden period columns are accounted for.
- **Windows non-admin CI launcher:** Grant the current user access in `TokenDefaultDacl` and `TokenOwner` in `src/test/launcher/run-without-admin.ps1`.

## [2.0.7] · 2026-12-03

- Connect local Node.js CLI requests (`save-to-ts`, `save-sites`, `save-to-pg`, `java-refresh`, first-start observation, dev host health checks, and both phases of Vite publication — `GET /api/root/deploy-state` and `POST /api/root/deploy-js`) directly over IPv4 `127.0.0.1` with a non-proxying `node:http` agent that resolves on response headers, safely cancels unneeded or non-OK response streams without masking HTTP status or auth-error headers, releases consumed response buffers promptly, and preserves logical `Host` and `Origin: http://localhost:<port>` headers. This avoids `ETIMEDOUT` / IPv6 mismatches on Windows machines where `autoSelectFamily` stalls on `::1` and prevents `NODE_USE_ENV_PROXY=1` + `NO_PROXY=localhost` from routing local `X-Deploy-Token` or `Cookie` headers through an HTTP proxy.
- Decode Windows ANSI code page paths in PostgreSQL `postmaster.pid` and compare data directories physically via `realpathSync.native`, fixing managed project PostgreSQL startup and reconnect in directories with non-ASCII characters (such as `Café`).
- Bind `typeser dev` launched through `npm` (`npm run dev` / `npm exec`) to its launching `npm` session (stdin EOF and ancestor `npm` process lifetime) and host Vite on a TypeSer-owned `http.Server` in `middlewareMode` (with HMR attached to that server) so Vite never installs its own `stdin`/SIGTERM `process.exit()` handlers and never interferes with any plugin's listeners (including `async configResolved()` or early `pre` plugins across `server.restart()`), so terminating `npm` (even during `javaHost: "source"` Maven Wrapper compilation, in Linux containers without `--init`, or with `stdin` redirected to `NUL`) drains live build process-group members without stalling on exited zombies, cleanly shuts down Vite, Java and managed PostgreSQL (`pg_controldata` = `shut down`) and frees the ports for restart, while keeping `q + Enter` and signal handling unchanged for direct CLI runs.
- Copy selected platform sources and assets byte-for-byte (`copyFile`) in `scripts/pack-release.mjs` without manual LF/CRLF conversion (relying on `.gitattributes` — including `*.webp`, `*.woff`, and `*.woff2` as binary — and a fresh clean checkout of the release commit per `CONTRIBUTING.md`), restrict `.github/workflows/release-draft.yml` and `scripts/prepare-github-release.mjs --apply` to `refs/heads/main`, require a verified Git checkout whose `package.json`, `packages/create-typeser/package.json` and `CHANGELOG.md` match `HEAD` (`TYPESER_RELEASE_TARGET`) before calling GitHub, and keep existing pinned drafts from drifting if `main` advances. Reuses `@typeser/java-host@2.0.1`.

## [2.0.6] · 2026-12-03

- Keep the development Java host attached to the dev session console (`detached: false`) and stop it automatically when the parent `typeser dev` stdin pipe closes, preventing orphaned `java` processes (`TypeSer port ... is already in use`) after closing the terminal or terminating `npm run dev` abruptly.
- Add `.github/workflows/release-draft.yml` (`scripts/prepare-github-release.mjs`) to automatically create or update a Draft GitHub Release from `package.json` and `CHANGELOG.md` after a release PR is merged into `main`. Reuses `@typeser/java-host@2.0.1`.

## [2.0.5] · 2026-12-03

- Start the project-managed PostgreSQL server directly under the Windows desktop account during setup and `npm run dev`, inheriting the parent console so worker processes do not open extra terminal windows and avoiding the `pg_ctl start` process-token error on affected machines.
- Fix narrow-viewport choice-field button sizing and `Search commands` layout on the mobile Warehouse stock page (`/sku-stock`).
- Add `WebSite` JSON-LD metadata and include the `TypeSer` brand in the landing page `<h1>`. Reuses `@typeser/java-host@2.0.1`.

## [2.0.4] · 2026-12-02

- Inline compiled PostgreSQL `slice_last` and `slice_first` register functions by replacing `to_jsonb`/`jsonb_populate_record` with flat physical-column projections aligned to `pg_attribute.attnum` (skipping `attisdropped` columns and synthesizing `active$` for recorder-bound registers).
- Optimize PostgreSQL Dynamic View tree windows: skip `__retained` window ranking when the retained key list is empty, defer row JSON and `has_children` evaluation from `__base` to `__page` for custom-query windows, narrow `__base AS MATERIALIZED` to register-backed, source-tree, retained, grouped-header, and search windows so wide-row flat custom queries avoid temporary disk spills, and simplify root `parent$` filters when PostgreSQL's rewritten view tree and validated inheritable `NOT NULL` constraints (`NOT connoinherit`) prove non-nullability.
- Skip building the full `fixed_settings$` JSON serialization expression in `a_call_www_view_query` when `fixed_settings$` is empty, serializing only non-default `filter$` and `order$` parts. Reuses `@typeser/java-host@2.0.1`.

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
