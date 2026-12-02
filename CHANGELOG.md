# Changelog

This project follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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
