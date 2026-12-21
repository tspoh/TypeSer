# Contributing to TypeSer

Find the owner of a change in the source map. Type and field identities connect application declarations, stored rows, generated site metadata and forms. Preserve existing codes and references when changing names or moving files. Edit canonical sources and regenerate derived outputs through their normal commands. [Source map](src/README.md) · [Source blocks](docs/source-authoring.md)

## Check a focused change

| Area | Command from the checkout root |
| --- | --- |
| Platform or configuration types | `npm run typecheck` |
| Launcher and Vite types | `npm run typecheck:tooling` |
| Registry and application paths | `node scripts/typeser.mjs check` |
| Runtime and source authoring regression suite | `node scripts/typeser.mjs tool check-platform-review` |
| Metadata, references, form layout and Save to TS fixtures | `node scripts/typeser.mjs tool check-runtime-fixtures` |
| Ordinary groups, tabbed floating forms and keyboard focus in Chromium | `node src/test/runtime/forms/check-form-layout-browser.mjs` (set `CHROME_BIN` for a custom browser path) |
| Metadata and publication model | `node src/test/demo/check-demo-model.mjs` |
| Parser or rewrite rules for authored source blocks | `node src/test/authoring/check-source-authoring.mjs` |
| Configuration save commands with both templates and a test API | `node scripts/typeser.mjs tool check-configuration-authoring` |
| Application forms, styles and navigation | Exercise the changed route locally. To verify a bundle, build the affected site, e.g. `npm run build-demo` for the Warehouse demo. |
| Java host and publication services | `mvn test` |

Run `npm ci` in the checkout before the TypeScript and frontend checks. Database checks require a dedicated development target. Keep real settings, tokens, customer data and run logs out of a contribution. [Contributor database and Java host](docs/operations.md#prepare-a-development-database)

The platform review runs locally with the bundled templates and installed npm dependencies. It exercises the client filter predicates with `check-filter-semantics --browser-only`. For comparison with PostgreSQL, set `TYPESER_ALLOW_DATABASE_TESTS=1`, `TYPESER_TEST_DATABASE_URL`, `TYPESER_TEST_SCHEMA` and `TYPESER_TEST_DATABASE_ROLE`, then run `node scripts/typeser.mjs tool check-filter-semantics`. Use a published test schema and a role whose sessions default to read-only.

For the column-nullability probe, pass the disposable database to psql with both `-d` and `-v database=...`. On Windows, the registration probe takes `--psql` (path to `psql.exe`), `--database`, `--cluster` (PostgreSQL system identifier) and `--oid` (database OID). It checks the target before exercising registration inside transactions that roll back. [Column checks](src/test/postgres/check-column-nullability.sql) · [Registration checks](src/test/postgres/check-registration-sql.mjs)

### When to run the full generator checks

Run `node src/test/demo/check-demo-sites.mjs` once for the completed change when any of these conditions applies.

- A shared generator rule changes what Save to TS preserves, what Save Sites emits for each site, or how the platform builds PostgreSQL metadata. Examples include rewriting imports, retaining authored methods, selecting forms for a site and generating trigger headers.
- A configuration shows an unexplained generation failure. Examples include a second save changing files with identical inputs, a missing authored method, or a form appearing on the wrong site.
- You change this regression suite or its reference fixtures, or the owner explicitly requests a full generator check.

The command already runs `check-application-user-sites.mjs` for the full set of generator scenarios. For an ordinary change to one form or catalog using existing metadata types, regenerate its projections when required, typecheck the change and exercise the affected site. Use the same criteria for QA and PROD. A passing full run covers both environments while its source and test inputs are identical. [Configuration save commands](docs/source-authoring.md#run-from-node)

### Database checks

For the request and field-index checks, publish the Warehouse template in a disposable database named `request_access_verification`. Run these commands from the repository root using the fixture database owner. The access check creates two fixture users inside a transaction and rolls it back.

```powershell
psql -X -v ON_ERROR_STOP=1 -d request_access_verification -f src/test/demo/check-published-field-indexes.sql
psql -X -v ON_ERROR_STOP=1 -d request_access_verification -f src/test/demo/check-request-access.sql
```

After the first publication, `src/test/demo/check-first-publication.sql` verifies the shelf life of Rolled oats, the three seeded warehouse attachments and their stored file signatures.

With the local demo sites running and `psql` on PATH, run `node src/test/runtime/forms/check-form-layout-browser.mjs --developer-demo --demo-origin=http://localhost:15321` to exercise the feature gallery, navigation search and file permissions. The test uploads and deletes a sample attachment on the latest North inventory.

For warehouse inventory, publish the template in a disposable database named `warehouse_verification`. The check posts and reverses documents, counts stock, saves SKU properties and exercises individual and group permissions in a transaction that rolls back.

```powershell
psql -X -v ON_ERROR_STOP=1 -d warehouse_verification -f src/test/demo/check-warehouse-stock.sql
psql -X -v ON_ERROR_STOP=1 -d warehouse_verification -f src/test/postgres/check-document-string-number.sql
```

For register totals and slices, publish the Warehouse template with its initial data in a disposable database named `register_auxiliary_verification`. The SQL check rolls back its two-resource fixture and compares incremental results with a full rebuild. The Node check opens three `psql` connections to the same database using the standard libpq environment. It commits and removes its own test movements while checking concurrent postings.

```sh
psql -X -v ON_ERROR_STOP=1 -d register_auxiliary_verification -f src/test/postgres/check-register-auxiliary.sql
psql -X -v ON_ERROR_STOP=1 -d register_auxiliary_verification -f src/test/postgres/check-compiled-stock-balance.sql
node src/test/postgres/check-register-concurrency.mjs
```

### Catalog hierarchy regression

Use a disposable local Warehouse application and its own PostgreSQL database. In the checkout run `node src/test/fixtures/install-hierarchy.mjs <disposable-project>`. In that copy, run the following from its root with the local DBA service available.

```sh
node scripts/typeser.mjs save-to-ts dev demo_typeser
node scripts/typeser.mjs tool complete-metadata-source solutions.demo/demo_typeser/md.tsx --check
node scripts/typeser.mjs save-sites dev demo_typeser
node scripts/typeser.mjs save-to-pg dev demo_typeser
npm run typecheck
```

Set `PGHOST`, `PGPORT`, `PGDATABASE` and `PGUSER` for that same local test database. The migration test requires an empty test catalog and restores its source. Run it separately from the browser test and concurrent writers. From the checkout run the following, substituting the local application URL and fixture path.

```sh
psql -Xw -v ON_ERROR_STOP=1 -f src/test/postgres/check-hierarchy.sql
node src/test/postgres/check-hierarchy-concurrency.mjs
node src/test/postgres/check-hierarchy-migration.mjs <disposable-project>
node src/test/runtime/forms/check-form-layout-browser.mjs --hierarchy --demo-origin=http://localhost:<application-port>
node src/test/runtime/forms/check-form-layout-browser.mjs --hierarchy-configurator --demo-origin=http://localhost:<dba-port>
```

### Isolated Warehouse PostgreSQL 18 suite

Run the self-contained PostgreSQL 18 suite from the public checkout root. It initializes an ephemeral local PostgreSQL 18 cluster on an unused loopback port, publishes `demo_typeser` into the disposable database `typeser_post208_verification`, runs all seven `demo_typeser` SQL regression suites (`check-pub05-cascade-delete.sql`, `check-characteristics-shared-and-numbers.sql`, `check-marked-deletion.sql`, `check-save-obj-params.sql`, `check-standard-object-commands.sql`, `check-safe-number-range.sql`, `check-event-log.sql`) and the multi-session concurrency suite (`check-cascade-and-master-concurrency.mjs`), and stops and deletes the temporary cluster on both success and failure. Set `TYPESER_PG_BIN` if PostgreSQL 18 binaries are not on `PATH` or in a standard install location.

```sh
node src/test/postgres/run-demo-postgres-suite.mjs
```

## Prepare the npm release

A contributor works in the public checkout and submits a pull request. A clean clone includes the blank application and the Warehouse demo. Run `npm ci` once to install the workspace links. For browser or configuration TypeScript changes, Vite uses the current sources. Rebuild the Java host after changing Java and the packaged Node tools after changing their implementation. [Application and platform sources](docs/source-authoring.md#three-ways-to-work-with-typeser)

Run the checks from the Git checkout. Build the platform and initializer archives with `npm run pack:release` and `npm run pack:create`. Place the matching Java host archive beside the platform in `.local/npm-release/` or build it with `npm run pack:host`. Run `npm run check:split-host` to check local, hoisted and missing binary hosts and the source build.

Run `npm run check:create` without arguments for a clean installation. It builds the checkout's Node tools and Java host, exercises the consumer's actual `npm create` command and starts a disposable database and application. Make sure Maven is on PATH. On Windows this run uses Python 3 (`python` on PATH) to observe visible terminal windows and verify that PostgreSQL workers share the server's console. [Local installation instructions](packages/create-typeser/README.md)

Run the upgrade check separately with the **previous initializer and previous platform**, in that order. For a previous platform that requires a separate Java host, put its matching host archive beside it too. The check edits a record in a disposable project and installs the platform and its matching host. With the application stopped, it runs the packaged [PostgreSQL 18 upgrade](docs/operations.md#add-exchange-plan-support) on the test database. It verifies that the type and publication version stay unchanged during the upgrade, then checks the edited record after restart and Save to PG. Look for `same PostgreSQL application row after restart and Save to PG` in the output. This example upgrades from 2.0.16.

```sh
npm run check:create -- .local/npm-release/create-typeser-2.0.16.tgz .local/npm-release/typeser-2.0.16.tgz
```

### Test the installation matrix

Run `npm run check:docs` for local links and the [known startup commands](packages/create-typeser/README.md#choose-a-starting-point). The check parses the table with the initializer's real argument parser. It never runs Markdown. For pinned Restaurant links, supply a checkout with the named Git tags using `npm run check:docs -- --restaurant-tags <checkout>`. This checks the referenced file and the code inside each linked line range locally. Without that checkout, the check reports the skipped content verification.

For local trials set `TYPESER_RELEASE_SET` to a fresh simple name before running the pack commands and `check:create`. The archives go under `.local/npm-release/<name>/` and packing refuses to replace an archive in that set. Leave it unset for the default directory. Use the actual archive paths in the following order.

```sh
npm run check:candidate -- --database --built-here <initializer.tgz> <platform.tgz> <host.tgz>
npm run check:candidate -- --database --built-here <initializer.tgz> <platform.tgz> <host.tgz> <configuration.tgz> --configuration-source <configuration-checkout>
```

Use `--built-here` only when the first three archives came from the current Git checkout. Supply the configuration checkout only if it produced the fourth archive. The report under `.local/candidate-*/report.json` records the supplied provenance, working tree state, versions, SHA-512 digests and scenario results. Keep the archives with the report. A working tree trial does not establish the contents of a published package.

The first command uses the packaged blank configuration to exercise blank, Warehouse, installed packages, editable sample and clean copies, extra sites, source preparation, setup and interrupted first publication. It runs `npm create` from an isolated client with a temporary registry for configuration packages. The second command tests a separately supplied sample and clean template, including its `verify` script with `--stage dataset,server` when present. Pass a trusted `--clean-check <file.sql>` to check package-specific starting data in the disposable clean database. The SQL must return `PASS`. No external configuration is required by CI.

With `--database`, add `--previous-platform <older-typeser.tgz>` to test substitution of a different platform version at the original archive path. The first command also moves `latest` and `next` to that version in a temporary registry after setup. Without an older archive the test removes those tags and checks replacement with different bytes of the current version. All substitutions use private test copies.

Omit `--database` to run just the archive, dependency, source, target, type and build checks. Full runs need JDK 21–26 and PostgreSQL 18+ and create disposable local clusters. Check the reported schema versions and test the UI separately. Keep `check:create` for interactive setup, server attachment, MCP and upgrade coverage.

### Review and update project dependencies

Before every public TypeSer release, check all project dependencies and update them to the latest stable versions compatible with the platform.

- **npm packages.** From the checkout root, run `npm outdated --all` and `npm audit --include=dev --workspaces --include-workspace-root`. Cover the platform, bundled workspaces and their runtime, build and test dependencies. Update the owning manifests and refresh `package-lock.json`. For a vulnerable transitive dependency, check which package brings it in with `npm explain <name>`. Verify the updated lockfile with `npm ci` and repeat the audit. [npm outdated](https://docs.npmjs.com/cli/v11/commands/npm-outdated/) · [npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit/)
- **Java libraries and build plugins.** Run `mvn -f src/maven/parent.xml versions:display-parent-updates` for the shared Spring Boot parent and `mvn versions:display-dependency-updates versions:display-plugin-updates` for the host. Review `src/maven/host-parent.xml` for host-specific dependencies and plugins. Review upstream security advisories for the versions resolved by `mvn dependency:tree`. Apply updates in the POM that manages each version and run `mvn test`. [Shared parent](src/maven/parent.xml) · [Host POM](pom.xml) · [Maven version reports](https://www.mojohaus.org/versions/versions-maven-plugin/plugin-info.html)
- **Pinned toolchains.** Verify the Maven distribution URL and SHA-256 in `src/maven/wrapper/maven-wrapper.properties`. Check the supported versions of Node.js and its bundled npm, the JDK, Maven and PostgreSQL. When updating a pinned download, update its URL, checksum and expected version together. For a new Windows PostgreSQL 18 download, update the version, EDB binary ZIP URL and distributor SHA-256 in the [initializer release manifest](scripts/toolchains/postgresql-windows-18.json). [Windows toolchain manifest](scripts/toolchains/windows-x64.json)

### Build and verify the release archive

Build public npm archives in a fresh checkout of the exact release commit. Git can report a clean working tree even when files on disk still have CRLF from an earlier checkout. Use an unused directory and replace `RELEASE_SHA` with the full candidate SHA. [Repository line-ending rules](.gitattributes)

```sh
git worktree add --detach ../typeser-release-check RELEASE_SHA
cd ../typeser-release-check
git rev-parse HEAD
```

Confirm that `HEAD` matches the candidate SHA. Before packing, check every tracked file marked `eol=lf` for CRLF or mixed endings on disk. The Windows Maven wrapper `src/maven/wrapper/mvnw.cmd` uses CRLF by design. In Bash, the following command prints any offending paths and fails if it finds one.

```bash
set -o pipefail
git ls-files --eol -- ':(attr:eol=lf)' |
  awk '$2 == "w/crlf" || $2 == "w/mixed" { print; bad = 1 } END { exit bad }'
```

In PowerShell, use the following filter. Continue when Git succeeds and the filter returns no matches.

```powershell
git ls-files --eol -- ':(attr:eol=lf)' | Select-String '^i/\S+\s+w/(crlf|mixed)\s'
```

After the check passes, install dependencies and build in that checkout.

```sh
npm ci
npm run pack:release
```

`pack:release` packages the platform sources and builds the Node tools. The platform manifest pins the compatible Java host in `typeserHost`. For a TypeScript or compatible SQL patch, keep that pin and reuse the existing host release. When changing Java, its dependencies, or the host protocol, assign a new host version, build `npm run pack:host` and verify that archive with the platform. `npm run pack:create` builds the initializer independently. Each archive lands under `.local/npm-release/`. For a public release, make the pinned host available first, then the platform, then its initializer.

Install the platform and its matching binary host tarball in a clean application and run `npm audit --omit=dev` there to check the dependency tree users receive. If the audit identifies a vulnerable dependency, apply the available fix in the platform and repeat the check with a rebuilt archive.

From the fresh checkout, run `npm run check:package -- <previous.tgz> <candidate.tgz>` with the required host archive beside each platform archive. When reviewing an existing candidate, pass the path to the exact tarball proposed for publication. If its source bytes differ because of line endings, rebuild from the fresh checkout and repeat the check on the new tarball. Record the release commit SHA and the SHA-512 of the archive that passed.

Once the owner approves the release, check that the tarball matches the recorded SHA-512 and publish it with `npm publish <candidate.tgz>`. The checkout command `node scripts/typeser.mjs publish <environment> ...` deploys site bundles to a TypeSer application host. [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/) · [Site deployment](docs/operations.md#git-revisions-for-a-site-publication)

### Docker Hub release

The [Docker workflow](.github/workflows/docker-hub.yml) runs when the maintainer publishes a stable GitHub Release in `tspoh/TypeSer`. Publish the npm packages first, then publish the GitHub draft for the same commit on `main`. The workflow checks the current GitHub release, both npm `latest` versions and the exact `@typeser/java-host` pin before building and again before login. A missing package, a stale release or a failed local launch stops the workflow before it writes to Docker Hub. If npm metadata is still propagating, verify the versions and rerun the failed job.

1. Set the Docker Hub namespace in [docker/hub.json](docker/hub.json). Create public repositories named `typeser` for the image and `demo` for the Compose application under that namespace.
2. In the GitHub repository, create an [environment](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) called `docker-hub`. Restrict deployment to release tags matching `v*`. Set the environment variable `DOCKERHUB_USERNAME` to the Docker ID used for login and the environment secret `DOCKERHUB_TOKEN` to a [Docker access token](https://docs.docker.com/security/access-tokens/personal-access-tokens/) with read and write access to both repositories. No delete permission is required.
3. The workflow builds Linux AMD64 and ARM64 images, checks the ARM64 tools and starts the nine sites on AMD64. It publishes the versioned image and a Compose artifact pinned to the multi-platform image digest, reads the artifact back, then updates both `latest` tags.
4. After the first release, verify the following command on a clean Docker Desktop installation with free ports, replacing `NAMESPACE` with the configured namespace. Open Warehouse and the Configurator as described in the [Docker guide](docs/docker-dev.md).
5. Once anonymous pulls work, replace `pull_policy: build` in the [checkout Compose file](compose.yaml) with `image: docker.io/NAMESPACE/typeser:latest` and set `verified` in [docker/hub.json](docker/hub.json) to `true`. Remove the preview notices from the [website](solutions.demo/demo_typeser/app/public/landing.html), [README](README.md#quick-start) and [Docker guide](docs/docker-dev.md#start). Repeat the checkout quick start on a clean volume.

```sh
docker compose -f oci://docker.io/NAMESPACE/demo:latest up -d --wait
```

To check the Compose configuration locally without credentials or publication, run `node scripts/docker-release.mjs compose | docker compose -f - config`. The generated configuration uses the same ports, volume and health check as the [local build](docker/dev/compose.yaml).

## Describe a change

Include the expected and actual behavior, a minimal example in one of the bundled templates, the relevant tool versions and the commands you ran. For a publication issue, say which operation failed and whether PostgreSQL had already reported success. For a form issue, include the control or typed path, the last edit and the command used to save. [Release verification](docs/release-acceptance.md)
