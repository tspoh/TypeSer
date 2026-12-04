# Release acceptance

## TypeSer 2.0.6 · Automatic dev Java host cleanup and draft release workflow

Reusing `@typeser/java-host@2.0.1`, local verification on Windows x64 with JDK 26, PostgreSQL 18.6 and Node 24.18 covered `npm audit --include=dev --workspaces --include-workspace-root` (zero vulnerabilities), `npm run typecheck`, `npm run typecheck:tooling`, `npm run check:docs` (241 local links across 30 public guides), and all 13 launcher unit tests (`check-create-macos.mjs`, `check-create-windows-postgres.mjs`, `check-host-cleanup.mjs` confirming real `java.exe` unload and port release after abrupt parent `SIGKILL`, `check-release-draft.mjs` verifying `CHANGELOG.md` parsing and idempotent Draft GitHub Release API calls, and `check-install-versions.mjs`).

## TypeSer 2.0.5 · Direct Windows PostgreSQL startup and mobile layout fixes

Reusing `@typeser/java-host@2.0.1`, local verification on Windows x64 with PostgreSQL 18.6 and Node 24.18 covered direct `postgres.exe` console-inheriting startup and graceful shutdown (0 extra terminal windows during setup and `npm run dev` with `pg_ctl start` blocked), `npm audit --include=dev --workspaces --include-workspace-root` (zero vulnerabilities), `npm run typecheck`, `npm run typecheck:tooling`, `npm run check:docs` (241 local links across 30 public guides), launcher unit tests (`check-create-macos.mjs`, `check-create-windows-postgres.mjs`, `check-install-versions.mjs` — 8/8 passed), and mobile `/sku-stock` and landing page checks (320/360/390/1280 px, light/dark themes, `WebSite` + `SoftwareSourceCode` JSON-LD).

## TypeSer 2.0.4 · PostgreSQL `slice_last`/`slice_first` inlining and Dynamic View window optimization

Reusing `@typeser/java-host@2.0.1`, local acceptance verified `typeser-2.0.4.tgz` and `create-typeser-2.0.4.tgz` with `npm run check:package` (`2.0.3 → 2.0.4`, application sources and POM preserved, TS/Java/SQL and both templates matched, application and packaged Warehouse demo built), `npm audit --include=dev --workspaces --include-workspace-root` (zero vulnerabilities), `npm run typecheck`, `npm run typecheck:tooling`, `check-register-oracle` (1,337 compiler checks), `check-independent-periodic-compiler`, `check-demo-mcp`, `check-demo-sites` (16 generator cases across 3 sites), `check-compiled-slice-pg` (compiler-generated dated and unbounded `slice_last` under `r1_runtime`), and PostgreSQL 18.6 regression suites (`check-sku-stock-perf.sql`, `check-warehouse-stock-plan.sql`, `check-hierarchy-null-groups.sql`, `check-sku-kind-filter.sql`).

## TypeSer 2.0.3 · Blank consumer dev pre-bundling and Windows short-path fix

Reusing `@typeser/java-host@2.0.1`, local acceptance verified `typeser-2.0.3.tgz` and `create-typeser-2.0.3.tgz` with `npm run check:split-host` (pre-bundled Vite `react` and `react-dom/client` entries across `app`, `dba` and `auth`, plus `realpathSync.native` for Windows 8.3 short paths), `npm run check:package` (`2.0.1 → 2.0.3`), `npm audit` (zero vulnerabilities), and live Chromium rendering of a freshly created blank consumer application, its configurator, authentication site and Warehouse demo (`dev:` tab titles, zero console or network errors).

## TypeSer 2.0.1 · Split Java host delivery

Build `pack:release`, `pack:host` and `pack:create`. Check that the platform contains the build sources and zero JARs, and that the separate host version matches `typeserHost`. Run `npm run check:create` against these local archives. Run `npm run check:package -- <previous-platform.tgz> <candidate-platform.tgz>` with each required host archive beside its platform.

Local acceptance on Windows x64 used the three 2.0.1 tarballs. The platform archive contained zero JARs. The packed CLI entry points and Unix wrapper contained zero carriage returns. Upgrading a 2.0.0 application preserved its sources and POM, loaded its Java extension and built the Warehouse demo. The source-mode wrapper ran an application JUnit test. A content digest of the installed platform matched before and after the build. CI runs the same host smoke test on Windows and Linux with `npm run check:split-host`.

On a disposable PostgreSQL 18 server, the initializer used a named administrator, rejected a wrong password, published the application and demo, and resumed under trust authentication with an empty password. The external server kept its original start time throughout. A damaged source-build receipt was rebuilt, and the wrapper’s clean goal removed the cached builds after shutdown.

On Windows x64, Temurin 21.0.13.1 ran the JAR built on OpenJDK 26.0.1 with class-file major version 65. Both binary and source installations completed their first Save to PG for the application and demo, started a development session and served Home. The Maven suite passed on JDK 21 and 26. Its optional PostgreSQL MIME schema test also passed on both runtimes against a disposable PostgreSQL 18.7 instance. Windows tool installation verified the JDK 26.0.2.1 and PostgreSQL 18.7 archives. A Linux x64 container installed OpenJDK 26.0.2.1 and PostgreSQL 18.7 from exact conda-forge builds.

## TypeSer 2.0.0

| Surface | Reproducible acceptance check |
| --- | --- |
| Package contents | Use `npm run pack:release` and `npm run pack:create`, inspect both archives and install in an empty external project. Check for the host JAR, SQL, reference configuration, docs and matching versions. |
| Empty consumer | Choose a configuration name and a new database. Start `npm run dev`, edit the blank Home, run typecheck, Save to TS, Save Sites and Save to PG. Restart and verify the edit. |
| Connected demo | Repeat with `--with-demo`. Verify independent schema versions and routes for the workspace, portal and integration site. Verify the package can be upgraded while the consumer's configuration stays intact. |
| Warehouse | Load the large pack in a disposable workspace, inspect balances and documents, compare guest and authenticated visibility, print an invoice and open its XLSX in an independent spreadsheet application. |
| Distribution | Check the published package in a new Windows and Unix environment, then inspect production assets at the configured public origins without a session. Record the checksum and release revision. |

### Release acceptance results, November 29–30, 2026

| Check | Observed result |
| --- | --- |
| Fresh install on Windows x64 with PostgreSQL 18.6 | The initializer created the named application and published its schema. With the demo enabled, it also published `demo_typeser` and built the workspace, warehouse portal and integration site. The package upgrade test loaded the application's own Java extension. |
| Local registry install on Windows x64 and Linux x64 | Starting with an empty npm cache on each system, `npm create typeser@next storefront -- --with-demo` fetched both RC archives from a local registry, pinned the dependency to `2.0.0-rc.1`, and initialized both PostgreSQL schemas. |
| Public npm install (`@next` RC on Windows x64) | Starting from an empty npm cache against `registry.npmjs.org`, `npm create typeser@next my-app -- --with-demo` installed `typeser@2.0.0-rc.1` in 38 s with 0 vulnerabilities (`npm audit --omit=dev`), committed first Save to PG for both `my_app` and `demo_typeser`, passed `typecheck` and `build`, served all four dev sites with HTTP 200, and shut down cleanly. |
| Warehouse large pack | 20 item kinds, 3,600 generated SKUs and 10,000 movement documents containing 74,984 lines across five movement warehouses. Another 6,300 documents set minimum stock. The posted lines reconciled with the register. Rolled oats had 71 kg in North and 20 kg in South. |
| PostgreSQL schema changes | A table and a column renamed together retained the table OID, row UUID and field value. Switching SKU property hierarchy on and off retained the original row references and installed the new presentation function. A dependent unmanaged column stopped a shadow rebuild. |
| Production clients | The initial JavaScript and CSS measured 297,846 bytes gzip for the blank app and 364,645 bytes for the demo workspace. The site compiler checks covered the workspace, warehouse portal and integration site. |
| Automated suites | 3,918 runtime assertions across 17 fixtures. Maven reported 1,536 tests, zero skipped, zero errors and zero failures. |
| Guest browser and export | Chromium opened the landing page, Home, stock report, portal and receipt preview. The downloaded workbook contained both product lines, a total of 124, 17 merged ranges and two images. LibreOffice Calc 7.4 rendered the receipt on one A4 page with its logo, QR code, total and signature lines. The landing page fit both 1440- and 390-pixel viewports. |

Public `latest` publication and post-release verification follow the [release procedure](https://github.com/tspoh/TypeSer/blob/main/CONTRIBUTING.md#prepare-the-npm-release). [Current scope](limitations.md)
