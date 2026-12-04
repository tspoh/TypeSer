# Changelog

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

- Copy initializer sources (`bin/*.mjs`, `lib/*.mjs`, `lib/provision-server.sql`) byte-for-byte (`copyFile`) in `scripts/pack-create.mjs` without manual LF/CRLF conversion while keeping the executable LF guard on `bin/create-typeser.mjs`.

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
